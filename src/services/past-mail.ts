// SPEC.md section 7 (F1) and section 5, bank email: the last 30 days of bank alert emails, for the
// spending picture. It queues nothing for the scan and never moves mail sync's search window, so a
// payment read here never becomes an entry. The email text is dropped once parsed; the parsed debits
// stay in memory only, so a second read while bapp is open costs one search.
//
// It has a daily allowance of its own (`pastMailUnits`), so it never uses up the day's normal email
// checks. It paces itself like a fetch: half the provider's per-minute limit. A normal fetch uses the
// other half at most, so both at once stay within the limit.
import { dayKeyOf } from '@/lib/period';
import { MailboxNotConnectedError, MailMessageGoneError, MailRateLimitError } from '@/repositories/mail';
import type { UnitWindow } from '@/types/fetch';
import type { Mailbox, MailQuery } from '@/types/mail';
import type { ReadSignal } from '@/types/signals';

import { bankForSender } from './bank-email-parse';
import { BANK_PROFILES } from './bank-profiles';
import { emailDebitSignal, parseBankEmailSafely } from './email-signal';
import { backoffMs, FETCH_LIMITS, paceUnits } from './fetch-policy';
import type { Repositories, ServiceDeps } from './index';
import type { Wait } from './wait';

export const PAST_MAIL = {
  /** Units a day for this read alone: about 250 emails on Gmail. */
  dailyUnits: 15_000,
  /** Emails read before the picture is drawn again. */
  batch: 10,
  /** Rate-limit errors in a row before it stops. */
  maxRateLimits: 5,
} as const;

export type PastWindow = { from: string; to: string };
type OnBatch = (debits: ReadSignal[]) => void;

/** The read cannot go on now: asked to stop, no allowance left, or the provider keeps refusing. */
class Stopped extends Error {}

export class PastMailReader {
  /** Every email read since bapp opened: its debit, or null when it was none. */
  private readonly known = new Map<string, ReadSignal | null>();
  private last: Promise<unknown> = Promise.resolve();
  private minutes: Record<string, UnitWindow> = {};

  constructor(
    private readonly repos: Pick<Repositories, 'mail'>,
    private readonly deps: Pick<ServiceDeps, 'clock' | 'settings'>,
    private readonly wait: Wait,
  ) {}

  /**
   * Debits received in `window`, newest first, in batches. `complete` is false when it stopped before
   * the end: asked to, out of allowance, rate-limited, or a mailbox needs Reconnect. One read runs at
   * a time; a second waits for it. Throws the provider's own errors, such as no network, after
   * handing over what it found.
   */
  read(window: PastWindow, onBatch: OnBatch, stop: AbortSignal): Promise<{ complete: boolean }> {
    const run = this.last.then(() => this.readAll(window, onBatch, stop));
    this.last = run.catch(() => undefined);
    return run;
  }

  private async readAll(window: PastWindow, onBatch: OnBatch, stop: AbortSignal): Promise<{ complete: boolean }> {
    let complete = true;
    for (const mailbox of await this.repos.mail.listMailboxes()) {
      if (mailbox.state === 'removed') continue;
      if (!(await this.readMailbox(mailbox, window, onBatch, stop))) complete = false;
    }
    return { complete };
  }

  private async readMailbox(mailbox: Mailbox, window: PastWindow, onBatch: OnBatch, stop: AbortSignal): Promise<boolean> {
    const { mail } = this.repos;
    let batch: ReadSignal[] = [];
    let sinceBatch = 0;
    const handedOver = new Set<string>();
    const handOver = (key: string) => {
      const debit = this.known.get(key) ?? null;
      if (debit && debit.receivedAt >= window.from && debit.receivedAt <= window.to) batch.push(debit);
      handedOver.add(key);
    };
    const flush = () => {
      if (batch.length > 0) onBatch(batch);
      batch = [];
      sinceBatch = 0;
    };
    const call = <T extends { units: number }>(run: () => Promise<T>) => this.call(mailbox.id, run, flush, stop);
    try {
      if (mailbox.state !== 'connected' || (await mail.authorize(mailbox.id)) !== 'ready') return false;
      const search = await call(() => mail.search(mailbox.id, pastQuery(window.from, mail.senderDomainSearch)));
      const byDomain = new Set(search.byDomain);
      for (const messageId of search.messageIds) {
        if (stop.aborted) return false;
        const key = `${mailbox.id}/${messageId}`;
        if (!this.known.has(key)) this.known.set(key, await this.debitOf(mailbox.id, messageId, byDomain.has(messageId), call));
        handOver(key);
        sinceBatch += 1;
        if (sinceBatch >= PAST_MAIL.batch) flush();
      }
      return true;
    } catch (error) {
      // Out of allowance: what was read before still counts, or a second read that day would find nothing.
      if (error instanceof Stopped && !stop.aborted) {
        for (const key of this.known.keys()) if (key.startsWith(`${mailbox.id}/`) && !handedOver.has(key)) handOver(key);
      }
      if (error instanceof Stopped || error instanceof MailboxNotConnectedError) return false;
      throw error;
    } finally {
      flush();
    }
  }

  /** One email's debit, or null. An email found only by its domain has its sender checked before it is opened. */
  private async debitOf(mailboxId: string, messageId: string, checkSender: boolean, call: <T extends { units: number }>(run: () => Promise<T>) => Promise<T>): Promise<ReadSignal | null> {
    const { mail } = this.repos;
    try {
      if (checkSender) {
        const { sender } = await call(() => mail.readSender(mailboxId, messageId));
        if (!bankForSender(sender.from, BANK_PROFILES)) return null;
      }
      const { message } = await call(() => mail.read(mailboxId, messageId));
      const bank = bankForSender(message.from, BANK_PROFILES);
      const parsed = bank && parseBankEmailSafely(bank, message);
      return parsed?.kind === 'debit' ? emailDebitSignal(mailboxId, bank!, message, parsed.debit) : null;
    } catch (error) {
      if (error instanceof MailMessageGoneError) return null;
      throw error;
    }
  }

  /** Runs one provider call inside the allowance and the pace, and tries again after a rate limit. */
  private async call<T extends { units: number }>(mailboxId: string, run: () => Promise<T>, beforeWait: () => void, stop: AbortSignal): Promise<T> {
    for (let refused = 0; ; ) {
      if (stop.aborted) throw new Stopped();
      if ((await this.unitsToday()) >= PAST_MAIL.dailyUnits) throw new Stopped();
      const paused = this.paceLeft(mailboxId);
      if (paused > 0) {
        beforeWait();
        await this.wait(paused, stop);
        continue;
      }
      try {
        const result = await run();
        await this.spend(mailboxId, result.units);
        return result;
      } catch (error) {
        if (!(error instanceof MailRateLimitError)) throw error;
        refused += 1;
        if (refused >= PAST_MAIL.maxRateLimits) throw new Stopped();
        beforeWait();
        await this.wait(backoffMs(refused), stop);
      }
    }
  }

  /** How long until this mailbox's pace window ends, or 0 while it has units left. */
  private paceLeft(mailboxId: string): number {
    const minute = this.minutes[mailboxId];
    if (!minute || minute.units < paceUnits(this.repos.mail.unitsPerMinute)) return 0;
    const left = Date.parse(minute.start) + FETCH_LIMITS.paceWindowMs - Date.parse(this.deps.clock.now());
    // Longer than a window means the clock moved back: the window is over.
    return left > FETCH_LIMITS.paceWindowMs ? 0 : Math.max(0, left);
  }

  private async unitsToday(): Promise<number> {
    const day = await this.deps.settings.get('pastMailUnits');
    return day?.key === dayKeyOf(this.deps.clock.now()) ? day.units : 0;
  }

  private async spend(mailboxId: string, units: number): Promise<void> {
    const now = this.deps.clock.now();
    const minute = this.minutes[mailboxId];
    const age = minute ? Date.parse(now) - Date.parse(minute.start) : -1;
    const open = age >= 0 && age < FETCH_LIMITS.paceWindowMs;
    this.minutes[mailboxId] = open ? { start: minute.start, units: minute.units + units } : { start: now, units };
    await this.deps.settings.set('pastMailUnits', { key: dayKeyOf(now), units: (await this.unitsToday()) + units });
  }
}

/** Every bank bapp can read: at onboarding no account is known yet. */
function pastQuery(receivedAfter: string, domainSearch: boolean): MailQuery {
  const senderDomains = domainSearch ? BANK_PROFILES.flatMap((p) => p.senderDomains ?? []) : [];
  return {
    senders: BANK_PROFILES.flatMap((p) => p.senders),
    ...(senderDomains.length > 0 ? { senderDomains } : {}),
    subjectWords: [...new Set(BANK_PROFILES.flatMap((p) => p.subjectWords))],
    receivedAfter,
  };
}
