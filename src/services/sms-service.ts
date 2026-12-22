import { NOTIFICATION_READING } from '@/lib/features';
import { DuplicateUpiRefError, type EntriesRepository } from '@/repositories/entries';
import { SignalNotUnassignedError } from '@/repositories/payment-signals';
import type { AccountKey } from '@/types/accounts';
import { ENTRY_PAGE_SIZE, type Entry } from '@/types/ledger';
import type { CardState, PaymentSignal } from '@/types/payments';
import type { ReadSignal, SignalSource } from '@/types/signals';

import type { Repositories, ServiceDeps } from './index';
import { LedgerWrites } from './ledger-writes';
import { EmailSignalQueue } from './mail-sync';
import { buildCardState, CARD_RULES, holdKeepMs } from './outside-card';
import { planRelease, planScan, scanWindows, type ScanInput, type ScanSummary, type ScanWrite, type TimeWindow, type WriteOutcome, unseenSignals } from './scan-planner';
import { SignalAssigner } from './signal-assign';
import { signalReaders, type SignalReader } from './signal-readers';
import { AccountQuestions } from './tracked-accounts';

/** SPEC.md section 5: each scan re-reads 2 minutes before the last one, so nothing is missed. */
export const SCAN_OVERLAP_MS = 2 * 60_000;

export type ScanResult = ScanSummary & {
  /** False when reading was skipped: every source off or not permitted, or never onboarded. */
  read: boolean;
};

const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

/**
 * The scan (SPEC.md section 5): reads every signal source, loads what the scan planner decides
 * from, applies its writes in order, and publishes the card's state. Every matching rule lives in
 * `scan-planner.ts`.
 */
export class SmsService {
  /** Scans run one at a time, so a foreground scan and a poll never confirm the same payment twice. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly writes: LedgerWrites;
  private readonly assigner: SignalAssigner;
  private readonly readers: SignalReader[];
  private readonly questions: AccountQuestions;

  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
    /** Bank email debits a fetch found (mail-sync.ts). */
    emailQueue: EmailSignalQueue = new EmailSignalQueue(deps.settings),
  ) {
    this.writes = new LedgerWrites(repos, deps);
    this.assigner = new SignalAssigner(repos, this.writes, deps);
    this.readers = signalReaders(repos, deps.settings, emailQueue);
    this.questions = new AccountQuestions(repos, deps);
  }

  /**
   * SPEC.md section 5, when it runs. Reads new signals from every source that is on and permitted,
   * matches, pairs and places them, then auto-confirms payments older than 30 minutes. `force`
   * reads a source even when it is off or not permitted (the web dev panels). Emits
   * `entries-changed`, one `payment-confirmed` per matched payment, and `review-changed`. After a
   * scan that read, posts the new-account question (outside the scan queue, so Android's permission
   * prompt never holds up the next scan or an answer).
   */
  async scanAndMatch(force: readonly SignalSource[] = []): Promise<ScanResult> {
    const result = await this.serial(() => this.scan(force));
    if (result.read) await this.questions.ask();
    return result;
  }

  /**
   * SPEC.md section 5, new account found: your answer for `account`. Track places its held debits
   * as stale debits (`planRelease`); Ignore drops them. Either way a signal from another source held
   * with one of them goes with it. Then the account takes `state`. It runs in the scan queue, so no
   * scan holds a debit for the account in between. Emits what changed and `accounts-changed`.
   */
  settleHeld(account: AccountKey, state: 'tracked' | 'ignored'): Promise<ScanSummary> {
    return this.serial(() => this.settle(account, state));
  }

  /** Pending debits exist, so the app keeps polling (every 5 s for up to 2 minutes). */
  async hasPending(): Promise<boolean> {
    return (await this.repos.entries.listPending()).some((e) => e.kind === 'debit');
  }

  /**
   * Writes the copy the card reads: wallets, brand words and pending payments. Call after
   * any of those change, and before the app leaves for a UPI app. Every scan also publishes.
   */
  publishCardState(): Promise<void> {
    return this.serial(() => this.publish());
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async scan(force: readonly SignalSource[]): Promise<ScanResult> {
    const { entries, paymentSignals, walletCard, wallets, trackedAccounts } = this.repos;
    const now = this.deps.clock.now();
    // Read before the signals, so a payment you cancel or mark paid while they are read is caught by the guarded writes.
    const pending = await entries.listPending();
    const read = await this.read(force);
    let input: ScanInput = { now, signals: [], saved: [], entries: [], pending, confirmed: [], choices: [], waiting: [], wallets: [], accounts: [], picked: false };
    if (read) {
      // Read after the signals: a choice for a signal this read missed waits for the next scan.
      const choices = await walletCard.listChoices();
      const [seen, waiting, active, accounts, picked] = await Promise.all([
        read.length > 0 ? paymentSignals.listSeen(read.map((s) => s.id), read.flatMap((s) => s.upiRef ?? [])) : [],
        choices.length > 0 ? paymentSignals.listByStatus('unassigned') : [],
        wallets.list({ includeArchived: false }),
        trackedAccounts.list(),
        this.deps.settings.get('trackedAccountsPicked'),
      ]);
      // Only signals not saved before pair, match or join, so a read of repeats (most polls) loads nothing more.
      // Sized before the same-alert rule: which copy of an alert is a repeat depends on the saved signals these windows load.
      const windows = scanWindows(unseenSignals(read, seen));
      const [nearby, confirmed] = windows
        ? await Promise.all([paymentSignals.listReceivedBetween(windows.saved.from, windows.saved.to), debitsBetween(entries, windows.confirmed)])
        : [[], []];
      // Ticket 11: with each payment's linked signals, so the planner sees which sources a payment already has.
      const near = [...seen, ...nearby];
      const linkedSignals = windows && near.length > 0 ? await paymentSignals.listLinked(near.map((s) => s.id)) : [];
      const saved = [...new Map([...near, ...linkedSignals].map((s) => [s.id, s])).values()];
      // The planner reads an entry through the partner a read signal pairs with (duplicate rule).
      const entryIds = windows ? [...new Set(saved.flatMap((s) => s.entryId ?? []))] : [];
      const linked = (await Promise.all(entryIds.map((id) => entries.get(id)))).filter((e): e is Entry => e !== null);
      input = { now, signals: read, saved, entries: linked, pending, confirmed, choices, waiting, wallets: active, accounts, picked };
    }

    const plan = planScan(input);
    let step = plan.next();
    let noted = false;
    while (!step.done) {
      noted ||= step.value.kind === 'note-account';
      step = plan.next(await this.apply(step.value));
    }
    const result: ScanResult = { ...step.value, read: read !== null };
    if (read) await this.deps.settings.set('lastSmsScanAt', now);

    this.emit(result);
    if (noted) this.deps.events.emit({ type: 'accounts-changed' });
    await this.publish();
    return result;
  }

  private async settle(account: AccountKey, state: 'tracked' | 'ignored'): Promise<ScanSummary> {
    const { paymentSignals, trackedAccounts } = this.repos;
    const now = this.deps.clock.now();
    const { own, partners, placed } = await this.heldFor(account);

    let summary: ScanSummary = EMPTY_SUMMARY;
    if (state === 'ignored') {
      // Partners first: a failure part way leaves the account's own debits held, so answering again finds them.
      for (const signal of [...partners, ...own]) await paymentSignals.update(signal.id, { status: 'ignored' }, now);
    } else if (own.length + partners.length > 0) {
      // A partner that paired with a held debit joined no entry (`matched`, no entry). Held again,
      // the write that places it replaces it, like every other held row.
      for (const signal of partners) if (signal.status !== 'held') await paymentSignals.update(signal.id, { status: 'held' }, now);
      summary = await this.release([...own, ...partners], placed, now);
    }
    await trackedAccounts.setStates([{ ...account, state }], now);
    this.emit({ ...summary, read: true });
    this.deps.events.emit({ type: 'accounts-changed' });
    await this.publish();
    return summary;
  }

  /**
   * What an answer for `account` settles. `own`: its held debits. `partners`: the other signals of
   * their payments (ticket 11: up to three, linked through `paired_id` either way) that have no
   * entry: held with one, joined later as `matched`, or left held by an answer that failed part way
   * (found through the account's debit in the same payment). `placed`: the rest of those payments'
   * signals, which keep their entry. Two reads, none per row.
   */
  private async heldFor(account: AccountKey): Promise<{ own: PaymentSignal[]; partners: PaymentSignal[]; placed: PaymentSignal[] }> {
    const { paymentSignals } = this.repos;
    const mine = (s: PaymentSignal) => s.bankId === account.bankId && s.accountLast4 === account.last4;
    const held = await paymentSignals.listByStatus('held');
    const linked = held.length > 0 ? await paymentSignals.listLinked(held.map((s) => s.id)) : [];
    const payments = linkedPayments(linked).filter((payment) => payment.some(mine));
    const own = payments.flat().filter((s) => mine(s) && s.status === 'held');
    const others = payments.flat().filter((s) => !own.includes(s));
    const partners = others.filter((s) => !mine(s) && (s.status === 'held' || (s.status === 'matched' && s.entryId === null)));
    const placed = others.filter((s) => !partners.includes(s));
    return { own, partners, placed };
  }

  /**
   * Plans the released signals as a scan would read them. Their held rows go in with their links, so
   * a payment that holds one released signal takes no second signal of its source; every other held
   * signal stays out.
   */
  private async release(released: PaymentSignal[], placed: PaymentSignal[], now: string): Promise<ScanSummary> {
    const { entries, paymentSignals, wallets, trackedAccounts } = this.repos;
    const ids = new Set(released.map((s) => s.id));
    const signals = released.map(asRead);
    const windows = scanWindows(signals);
    if (!windows) return EMPTY_SUMMARY;
    const [pending, nearby, confirmed, active, accounts] = await Promise.all([
      entries.listPending(),
      paymentSignals.listReceivedBetween(windows.saved.from, windows.saved.to),
      debitsBetween(entries, windows.confirmed),
      wallets.list({ includeArchived: false }),
      trackedAccounts.list(),
    ]);
    // Ticket 11: with each nearby payment's linked signals, so the planner sees which sources a payment already has.
    const linkedSignals = nearby.length > 0 ? await paymentSignals.listLinked(nearby.map((s) => s.id)) : [];
    const heldRows = released.map((s): PaymentSignal => ({ ...s, status: 'held' }));
    const saved = [...new Map([...heldRows, ...nearby, ...linkedSignals, ...placed].map((s) => [s.id, s])).values()].filter((s) => ids.has(s.id) || s.status !== 'held');
    const entryIds = [...new Set(saved.flatMap((s) => s.entryId ?? []))];
    const linked = (await Promise.all(entryIds.map((id) => entries.get(id)))).filter((e): e is Entry => e !== null);
    const input: ScanInput = { now, signals, saved, entries: linked, pending, confirmed, choices: [], waiting: [], wallets: active, accounts, picked: true };

    const plan = planRelease(input);
    let step = plan.next();
    while (!step.done) step = plan.next(await this.apply(step.value));
    return step.value;
  }

  /**
   * Signals from every reader that is on (or forced), from `lastSmsScanAt` minus the overlap; the
   * first run reads from `onboardedAt`. Null when nothing was read.
   */
  private async read(force: readonly SignalSource[]): Promise<ReadSignal[] | null> {
    const on: SignalReader[] = [];
    for (const reader of this.readers) {
      // Every reader prepares, so the listener gets its config even when a source is forced or off.
      if ((await reader.prepare()) || force.includes(reader.source)) on.push(reader);
    }
    if (on.length === 0) return null;
    const last = await this.deps.settings.get('lastSmsScanAt');
    const from = last !== null ? shift(last, -SCAN_OVERLAP_MS) : await this.deps.settings.get('onboardedAt');
    if (from === null && force.length === 0) return null;
    // Every source shares one cursor: a scan reads each from the last scan minus the overlap.
    const signals: ReadSignal[] = [];
    for (const reader of on) signals.push(...(await reader.readSince(from ?? '')));
    return signals;
  }

  private async apply(write: ScanWrite): Promise<WriteOutcome> {
    const { paymentSignals, walletCard } = this.repos;
    const now = this.deps.clock.now();
    switch (write.kind) {
      case 'save':
        return (await paymentSignals.insert(write.signal, now)) ? { kind: 'saved' } : { kind: 'seen' };
      case 'match':
        return this.signalWrite(write.signal.entryId, await this.writes.matchSignal(write.signal, write.patch, write.expected));
      case 'pair':
        return this.signalWrite(write.entry?.id ?? null, await this.writes.pairSignal(write.signal, write.partnerPatch, write.entry));
      case 'assign': {
        try {
          return { kind: 'assigned', entry: await this.assigner.assign(write.signal, write.wallet) };
        } catch (error) {
          // A UPI reference already on an entry, or a signal you assigned or ignored since the scan read it.
          if (error instanceof DuplicateUpiRefError || error instanceof SignalNotUnassignedError) return { kind: 'failed' };
          throw error;
        }
      }
      case 'ignore':
        await paymentSignals.update(write.signalId, { status: 'ignored' }, now);
        return { kind: 'saved' };
      case 'auto-confirm':
        return (await this.writes.updateIf(write.entryId, 'pending', write.patch)) ? { kind: 'saved' } : { kind: 'changed', current: await this.repos.entries.get(write.entryId) };
      case 'drop-choices':
        await walletCard.removeChoices(write.ids);
        return { kind: 'saved' };
      case 'note-account':
        await this.repos.trackedAccounts.noteSeen([write.account], now);
        return { kind: 'saved' };
    }
  }

  private async signalWrite(entryId: string | null, write: 'saved' | 'seen' | 'changed'): Promise<WriteOutcome> {
    if (write !== 'changed') return { kind: write };
    return { kind: 'changed', current: entryId ? await this.repos.entries.get(entryId) : null };
  }

  private async publish(): Promise<void> {
    await this.repos.walletCard.publishState(await this.cardState());
  }

  /**
   * The state the card reads, built from the current settings, wallets, pending and recent Pay
   * flow payments and tracked accounts. Mail sync decides a bank email's card by it (card rules 1 to 6).
   */
  async cardState(): Promise<CardState> {
    const now = this.deps.clock.now();
    // Rule 4 also reads Pay flow payments confirmed within a day and 2 hours: their bank email can come that late.
    const recentWindow = { from: shift(now, -holdKeepMs(CARD_RULES)), to: shift(now, CARD_RULES.holdAfterMs) };
    const [smsEnabled, notificationsEnabled, theme, wallets, pending, recent, totals, accounts, picked] = await Promise.all([
      this.deps.settings.get('smsEnabled'),
      // A phone that turned it on before it was switched off (SPEC.md D25) keeps the setting; the card ignores it.
      NOTIFICATION_READING && this.deps.settings.get('notificationsEnabled'),
      this.deps.settings.get('theme'),
      this.repos.wallets.list({ includeArchived: false }),
      this.repos.entries.listPending(),
      debitsBetween(this.repos.entries, recentWindow),
      this.repos.entries.totals(),
      this.repos.trackedAccounts.list(),
      this.deps.settings.get('trackedAccountsPicked'),
    ]);
    return buildCardState({ smsEnabled, notificationsEnabled, theme, wallets, pending, recent, totals, accounts, picked, now });
  }

  private emit(result: ScanResult): void {
    const changed = [...result.confirmed, ...result.upgraded, ...result.autoConfirmed, ...result.added, ...result.attached];
    if (changed.length > 0) {
      this.deps.events.emit({ type: 'entries-changed', walletIds: [...new Set(changed.map((e) => e.walletId))] });
    }
    for (const entry of result.confirmed) this.deps.events.emit({ type: 'payment-confirmed', entry });
    // Adds and skips may come from signals that were waiting in To review. A held or dropped signal
    // takes its paired partner out of To review.
    const setAside = [...result.held, ...result.dropped].some((s) => s.pairedId !== null);
    if (result.unassigned.length > 0 || result.added.length > 0 || result.skipped.length > 0 || setAside) this.deps.events.emit({ type: 'review-changed' });
  }
}

const EMPTY_SUMMARY: ScanSummary = { confirmed: [], upgraded: [], unassigned: [], autoConfirmed: [], duplicates: 0, added: [], skipped: [], attached: [], held: [], dropped: [] };

/** A saved signal as a signal reader returns it. */
function asRead(signal: PaymentSignal): ReadSignal {
  const { status: _status, entryId: _entryId, pairedId: _pairedId, ...read } = signal;
  return read;
}

/** `signals` split into payments: the groups linked through `pairedId` either way (ticket 11). */
function linkedPayments(signals: PaymentSignal[]): PaymentSignal[][] {
  const byId = new Map(signals.map((s) => [s.id, s]));
  const back = new Map<string, PaymentSignal[]>();
  for (const s of signals) if (s.pairedId !== null) back.set(s.pairedId, [...(back.get(s.pairedId) ?? []), s]);
  const seen = new Set<string>();
  const payments: PaymentSignal[][] = [];
  for (const start of signals) {
    if (seen.has(start.id)) continue;
    const payment: PaymentSignal[] = [];
    const queue = [start];
    for (let s = queue.pop(); s !== undefined; s = queue.pop()) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      payment.push(s);
      const partner = s.pairedId === null ? undefined : byId.get(s.pairedId);
      queue.push(...(partner ? [partner] : []), ...(back.get(s.id) ?? []));
    }
    payments.push(payment);
  }
  return payments;
}

/** Every outgoing entry that started inside `window`; the planner keeps the confirmed debits. */
export async function debitsBetween(entries: EntriesRepository, window: TimeWindow): Promise<Entry[]> {
  const found: Entry[] = [];
  let cursor: string | null = null;
  do {
    const page = await entries.list({ direction: 'out', from: window.from, to: window.to, limit: ENTRY_PAGE_SIZE, cursor });
    found.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return found;
}
