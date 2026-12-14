import { DuplicateUpiRefError, type EntriesRepository } from '@/repositories/entries';
import { SignalNotUnassignedError } from '@/repositories/payment-signals';
import { ENTRY_PAGE_SIZE, type Entry } from '@/types/ledger';
import type { ReadSignal, SignalSource } from '@/types/signals';

import type { Repositories, ServiceDeps } from './index';
import { LedgerWrites } from './ledger-writes';
import { EmailSignalQueue } from './mail-sync';
import { buildCardState } from './outside-card';
import { freshSignals, planScan, scanWindows, type ScanInput, type ScanSummary, type ScanWrite, type TimeWindow, type WriteOutcome } from './scan-planner';
import { SignalAssigner } from './signal-assign';
import { signalReaders, type SignalReader } from './signal-readers';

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

  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
    /** Bank email debits a fetch found (mail-sync.ts). */
    emailQueue: EmailSignalQueue = new EmailSignalQueue(),
  ) {
    this.writes = new LedgerWrites(repos, deps);
    this.assigner = new SignalAssigner(repos, this.writes, deps);
    this.readers = signalReaders(repos, deps.settings, emailQueue);
  }

  /**
   * SPEC.md section 5, when it runs. Reads new signals from every source that is on and permitted,
   * matches, pairs and places them, then auto-confirms payments older than 30 minutes. `force`
   * reads a source even when it is off or not permitted (the web dev panels). Emits
   * `entries-changed`, one `payment-confirmed` per matched payment, and `review-changed`.
   */
  scanAndMatch(force: readonly SignalSource[] = []): Promise<ScanResult> {
    return this.serial(() => this.scan(force));
  }

  /** Pending debits exist, so the app keeps polling (every 5 s for up to 2 minutes). */
  async hasPending(): Promise<boolean> {
    return (await this.repos.entries.listPending()).some((e) => e.kind === 'debit');
  }

  /**
   * Writes the copy the card reads: wallets, memory, brand words and pending payments. Call after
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
    const { entries, paymentSignals, walletCard, wallets, merchants, trackedAccounts } = this.repos;
    const now = this.deps.clock.now();
    // Read before the signals, so a payment you cancel or mark paid while they are read is caught by the guarded writes.
    const pending = await entries.listPending();
    const read = await this.read(force);
    let input: ScanInput = { now, signals: [], saved: [], entries: [], pending, confirmed: [], choices: [], waiting: [], wallets: [], memory: [], names: [], accounts: [], picked: false };
    if (read) {
      // Read after the signals: a choice for a signal this read missed waits for the next scan.
      const choices = await walletCard.listChoices();
      const [seen, waiting, active, memory, names, accounts, picked] = await Promise.all([
        read.length > 0 ? paymentSignals.listSeen(read.map((s) => s.id), read.flatMap((s) => s.upiRef ?? [])) : [],
        choices.length > 0 ? paymentSignals.listByStatus('unassigned') : [],
        wallets.list({ includeArchived: false }),
        merchants.list(),
        merchants.listNames(),
        trackedAccounts.list(),
        this.deps.settings.get('trackedAccountsPicked'),
      ]);
      // Only signals not saved before pair, match or join, so a read of repeats (most polls) loads nothing more.
      const windows = scanWindows(freshSignals(read, seen));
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
      input = { now, signals: read, saved, entries: linked, pending, confirmed, choices, waiting, wallets: active, memory, names, accounts, picked };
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
          return { kind: 'assigned', ...(await this.assigner.assign(write.signal, write.wallet, write.learn)) };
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
    const [smsEnabled, notificationsEnabled, askNewMerchants, theme, haptics, wallets, memories, nameMemories, pending, totals] = await Promise.all([
      this.deps.settings.get('smsEnabled'),
      this.deps.settings.get('notificationsEnabled'),
      this.deps.settings.get('askNewMerchants'),
      this.deps.settings.get('theme'),
      this.deps.settings.get('haptics'),
      this.repos.wallets.list({ includeArchived: false }),
      this.repos.merchants.list(),
      this.repos.merchants.listNames(),
      this.repos.entries.listPending(),
      this.repos.entries.totals(),
    ]);
    const now = this.deps.clock.now();
    await this.repos.walletCard.publishState(
      buildCardState({ smsEnabled, notificationsEnabled, askNewMerchants, theme, haptics, wallets, memories, nameMemories, pending, totals, now }),
    );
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

/** Every outgoing entry that started inside `window`; the planner keeps the confirmed debits. */
async function debitsBetween(entries: EntriesRepository, window: TimeWindow): Promise<Entry[]> {
  const found: Entry[] = [];
  let cursor: string | null = null;
  do {
    const page = await entries.list({ direction: 'out', from: window.from, to: window.to, limit: ENTRY_PAGE_SIZE, cursor });
    found.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return found;
}
