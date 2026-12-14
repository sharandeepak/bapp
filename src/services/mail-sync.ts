// .scratch/bank-email/spec.md, mail sync: one fetch of every connected mailbox, which queues parsed
// bank email debits for the scan. Mail sync never writes entries: the scan reads the queue through
// the email signal reader (signal-readers.ts). SPEC.md section 5, bank email.
//
// Tracer (ticket 07): no fetch policy or schedule yet. Refresh fetches every time. Tracked accounts
// apply in the scan (scan-planner.ts); a first sync lists the accounts of the budget month.
import { periodKeyOf, periodStart } from '@/lib/period';
import type { AccountKey } from '@/types/accounts';
import type { BankEmailParse, BankProfile, Mailbox, MailMessage, MailQuery } from '@/types/mail';
import type { ReadSignal } from '@/types/signals';

import { bankForSender, emailSignalTime, parseBankEmail } from './bank-email-parse';
import { BANK_PROFILES } from './bank-profiles';
import type { Repositories, ServiceDeps } from './index';
import type { ScanResult, SmsService } from './sms-service';
import { maskedSample, recordUnreadable, type UnreadableFound } from './unreadable-emails';

/** Spec, mail sync step 3: each search starts 10 minutes before the last successful fetch, so a slow email is not missed. */
export const FETCH_OVERLAP_MS = 10 * 60_000;
/** Queued signals are read by every scan within a day; the scan skips ones it saved before. */
export const QUEUE_KEEP_MS = 24 * 60 * 60_000;

const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

/** Spec, signal identity: namespaced by mailbox and message, so it never clashes with an SMS or notification id. */
export const emailSignalId = (mailboxId: string, messageId: string) => `e-${mailboxId}-${messageId}`;

/**
 * Email signals a fetch found, waiting for the scan. Each keeps the time it was queued; the scan
 * reads those queued since its cursor (`lastSmsScanAt` minus the overlap), so a scan that fails
 * reads them again. Kept in memory: a fetch and the scan that follows run in one JS process.
 */
export class EmailSignalQueue {
  private items: { signal: ReadSignal; queuedAt: string }[] = [];

  /** Adds `signals`, replacing a queued one with the same id, and drops ones older than a day. */
  push(signals: ReadSignal[], queuedAt: string): void {
    const ids = new Set(signals.map((s) => s.id));
    const cutoff = shift(queuedAt, -QUEUE_KEEP_MS);
    this.items = [...this.items.filter((i) => !ids.has(i.signal.id) && i.queuedAt >= cutoff), ...signals.map((signal) => ({ signal, queuedAt }))];
  }

  /** Signals queued at or after `from`. */
  since(from: string): ReadSignal[] {
    return this.items.filter((i) => i.queuedAt >= from).map((i) => ({ ...i.signal }));
  }

  /** Reset app: drops every queued signal. */
  clear(): void {
    this.items = [];
  }

  get size(): number {
    return this.items.length;
  }
}

export type MailFetchResult = {
  /** Emails read this fetch. */
  read: number;
  /** Debits queued for the scan. */
  queued: number;
  /** Alerts from a bank sender that looked like a debit but could not be read, per bank id. */
  unreadable: Record<string, number>;
  /** Units every search and read cost. */
  units: number;
  /** Mailboxes that lost consent: not searched until you reconnect them. */
  needsReconnect: string[];
};

export type RefreshResult = { fetch: MailFetchResult; scan: ScanResult };

/** Per mailbox, kept in memory for now (ticket 08 stores fetch state). */
type FetchState = { lastFetchAt: string; read: Map<string, string> };

export class MailSyncService {
  private readonly state = new Map<string, FetchState>();
  private running: Promise<MailFetchResult> | null = null;

  constructor(
    private readonly repos: Pick<Repositories, 'mail' | 'trackedAccounts'>,
    private readonly deps: ServiceDeps,
    private readonly queue: EmailSignalQueue,
    private readonly scanner: Pick<SmsService, 'scanAndMatch'>,
  ) {}

  /** SPEC.md section 5, Refresh: always fetches once, then scans, so what the fetch found reaches wallets and To review. */
  async refresh(): Promise<RefreshResult> {
    const fetch = await this.fetch();
    return { fetch, scan: await this.scanner.scanAndMatch() };
  }

  /** One fetch of every connected mailbox. A fetch already running is joined, not repeated. */
  fetch(): Promise<MailFetchResult> {
    this.running ??= this.fetchAll().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Reset app: waits for a running fetch to end. Its result or error stays with its caller. */
  async settle(): Promise<void> {
    await this.running?.catch(() => undefined);
  }

  /**
   * Reset app: waits for a running fetch to end, then forgets every mailbox's fetch state and the
   * queued signals no scan has read.
   */
  async forget(): Promise<void> {
    await this.settle();
    this.state.clear();
    this.queue.clear();
  }

  private async fetchAll(): Promise<MailFetchResult> {
    const result: MailFetchResult = { read: 0, queued: 0, unreadable: {}, units: 0, needsReconnect: [] };
    for (const mailbox of await this.repos.mail.listMailboxes()) {
      if (mailbox.state === 'removed') continue;
      // Spec, mail sync step 2. Notifying once and the Reconnect row come with tickets 12 and 14.
      if (mailbox.state === 'needs-reconnect' || (await this.repos.mail.authorize(mailbox.id)) === 'needs-reconnect') {
        result.needsReconnect.push(mailbox.id);
        continue;
      }
      await this.fetchMailbox(mailbox, result);
    }
    return result;
  }

  /**
   * Spec, mail sync steps 3 to 5, 8 and 10. Fetch state changes only when the whole mailbox was
   * fetched. A first sync before you picked tracked accounts reads from the start of the budget
   * month, so "Pick the accounts to track" lists the month's accounts; only debits after the
   * connection are queued.
   */
  private async fetchMailbox(mailbox: Mailbox, result: MailFetchResult): Promise<void> {
    const { mail, trackedAccounts } = this.repos;
    const startedAt = this.deps.clock.now();
    const previous = this.state.get(mailbox.id);
    const firstSync = !previous && !(await this.deps.settings.get('trackedAccountsPicked'));
    const monthStart = periodStart(periodKeyOf(startedAt));
    const from = previous ? shift(previous.lastFetchAt, -FETCH_OVERLAP_MS) : mailbox.connectedAt;
    const query: MailQuery = {
      senders: BANK_PROFILES.flatMap((b) => b.senders),
      subjectWords: [...new Set(BANK_PROFILES.flatMap((b) => b.subjectWords))],
      receivedAfter: firstSync && monthStart < mailbox.connectedAt ? monthStart : from > mailbox.connectedAt ? from : mailbox.connectedAt,
    };
    const accounts: AccountKey[] = [];
    const search = await mail.search(mailbox.id, query);
    result.units += search.units;

    const read = new Map([...(previous?.read ?? new Map<string, string>())].filter(([, receivedAt]) => receivedAt >= query.receivedAfter));
    const signals: ReadSignal[] = [];
    const unreadable: UnreadableFound[] = [];
    for (const messageId of search.messageIds) {
      if (read.has(messageId)) continue;
      const { message, units } = await mail.read(mailbox.id, messageId);
      result.units += units;
      result.read += 1;
      read.set(messageId, message.receivedAt);
      const bank = bankForSender(message.from, BANK_PROFILES);
      if (!bank) continue;
      const parsed = safeParse(bank, message);
      if (parsed.kind === 'unreadable') {
        result.unreadable[bank.id] = (result.unreadable[bank.id] ?? 0) + 1;
        unreadable.push({ bankId: bank.id, key: `${mailbox.id}/${message.id}`, sample: maskedSample(message) });
      }
      if (parsed.kind !== 'debit') continue;
      const { debit } = parsed;
      const receivedAt = emailSignalTime(debit.printed, message.sentAt, message.receivedAt);
      if (firstSync && debit.accountLast4 !== null && receivedAt >= monthStart) accounts.push({ bankId: bank.id, last4: debit.accountLast4 });
      // Spec, first sync: only debits after the connection become signals.
      if (receivedAt < mailbox.connectedAt) continue;
      signals.push({
        id: emailSignalId(mailbox.id, message.id),
        source: 'email',
        app: null,
        sender: bank.name,
        receivedAt,
        amount: debit.amount,
        payeeUpiId: debit.payeeUpiId,
        payeeName: debit.payeeName,
        upiRef: debit.upiRef,
        bankId: bank.id,
        accountLast4: debit.accountLast4,
        mailboxId: mailbox.id,
        messageId: message.id,
      });
    }
    if (unreadable.length > 0) {
      const { settings } = this.deps;
      await settings.set('unreadableEmails', recordUnreadable(await settings.get('unreadableEmails'), unreadable));
    }
    // Queued at the time of the push, not the fetch's start: a scan that ran while this fetch read
    // moved the cursor past the start, and would never read these.
    if (accounts.length > 0) {
      await trackedAccounts.noteSeen(accounts, this.deps.clock.now());
      this.deps.events.emit({ type: 'accounts-changed' });
    }
    this.queue.push(signals, this.deps.clock.now());
    result.queued += signals.length;
    this.state.set(mailbox.id, { lastFetchAt: startedAt, read });
  }
}

/**
 * SPEC.md section 5, bank email privacy: a bank parse function that throws is an unreadable alert.
 * Its error is dropped, never rethrown or logged, because a parser's message can quote the email.
 */
function safeParse(bank: BankProfile, message: MailMessage): BankEmailParse {
  try {
    return parseBankEmail(bank, message);
  } catch {
    return { kind: 'unreadable' };
  }
}
