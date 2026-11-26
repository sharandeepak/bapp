// SPEC.md section 2: monthly cycle. `runCycle` is pure; `CycleService` loads its state and saves the result.
import { periodKeyOf, periodsBetween, periodStart } from '@/lib/period';
import type { Entry, EntryTotal, Paise, PeriodKey, Wallet } from '@/types/ledger';

import { balancesByWallet } from './balance';
import type { Repositories, ServiceDeps } from './index';

export type CycleState = {
  /** The last period the cycle ran for, or null before the first run. */
  lastCycleKey: PeriodKey | null;
  /** Every wallet. Archived wallets are skipped. */
  wallets: Wallet[];
  /** Entry totals over all time, so balances and filled cycle slots can be read. */
  totals: EntryTotal[];
};

/** A cycle entry to insert. The service adds the id and the fixed fields. */
export type CycleDraft = {
  walletId: string;
  kind: 'credit' | 'expire';
  amount: Paise;
  periodKey: PeriodKey;
  occurredAt: string;
};

export type CycleResult = {
  /** The period to save as `lastCycleKey`. Never earlier than the saved one. */
  cycleKey: PeriodKey;
  entries: CycleDraft[];
};

const slotKey = (walletId: string, kind: string, periodKey: PeriodKey) => `${walletId}|${kind}|${periodKey}`;

/**
 * SPEC.md section 2: for each period after `lastCycleKey` up to the current one, in order, and each
 * active wallet: expire a positive balance in `expire` mode, then credit `monthlyAmount`.
 *
 * - First run (`lastCycleKey` null) handles only the current period, dated `now` (A7).
 * - Caught-up periods are dated local midnight on the 1st.
 * - The expired amount is the balance of earlier periods only; spends already dated in the period stay.
 * - A negative balance is never expired, so it carries in both modes (A9).
 * - A wallet with no monthly amount ("Other") gets no credit.
 * - A slot (wallet, kind, period) that already holds an entry is skipped, so a rerun adds nothing.
 * - A wallet with a monthly amount but no credit for the current period (added or restored since the
 *   last run) gets the current period's step, dated `now`.
 * - Clock moved backwards: nothing is added and `lastCycleKey` stays.
 */
export function runCycle(state: CycleState, now: string): CycleResult {
  const current = periodKeyOf(now);
  if (state.lastCycleKey !== null && current < state.lastCycleKey) return { cycleKey: state.lastCycleKey, entries: [] };

  const filled = new Set(state.totals.filter((t) => t.count > 0 && (t.kind === 'credit' || t.kind === 'expire')).map((t) => slotKey(t.walletId, t.kind, t.periodKey)));
  const active = state.wallets.filter((w) => w.archivedAt === null);
  const entries: CycleDraft[] = [];

  // The leftover a period expires is the balance at the end of the periods before it. Spends already
  // dated in `periodKey` (made before this run) come out of that period's credit, not the leftover.
  const balancesBefore = (periodKey: PeriodKey) => {
    const drafts: EntryTotal[] = entries.map((e) => ({ walletId: e.walletId, kind: e.kind, status: 'confirmed', periodKey: e.periodKey, amount: e.amount, count: 1 }));
    return balancesByWallet([...state.totals, ...drafts].filter((t) => t.periodKey < periodKey), periodKey);
  };

  const step = (wallet: Wallet, periodKey: PeriodKey, occurredAt: string, before: Map<string, { available: Paise }>) => {
    const leftover = before.get(wallet.id)?.available ?? 0;
    const expireSlot = slotKey(wallet.id, 'expire', periodKey);
    if (wallet.unusedMoney === 'expire' && leftover > 0 && !filled.has(expireSlot)) {
      entries.push({ walletId: wallet.id, kind: 'expire', amount: leftover, periodKey, occurredAt });
      filled.add(expireSlot);
    }
    const creditSlot = slotKey(wallet.id, 'credit', periodKey);
    if (wallet.monthlyAmount > 0 && !filled.has(creditSlot)) {
      entries.push({ walletId: wallet.id, kind: 'credit', amount: wallet.monthlyAmount, periodKey, occurredAt });
      filled.add(creditSlot);
    }
  };

  const catchUp = state.lastCycleKey === null ? [current] : periodsBetween(state.lastCycleKey, current);
  for (const periodKey of catchUp) {
    const occurredAt = state.lastCycleKey === null ? now : periodStart(periodKey);
    const before = balancesBefore(periodKey);
    for (const wallet of active) step(wallet, periodKey, occurredAt, before);
  }
  const missed = active.filter((w) => w.monthlyAmount > 0 && !filled.has(slotKey(w.id, 'credit', current)));
  if (missed.length > 0) {
    const before = balancesBefore(current);
    for (const wallet of missed) step(wallet, current, now, before);
  }
  return { cycleKey: current, entries };
}

export type CycleRunResult = {
  /** The saved `lastCycleKey`, or null when the cycle did not run (not onboarded). */
  periodKey: PeriodKey | null;
  /** Entries written by this run. */
  inserted: number;
};

/**
 * Runs `runCycle` on start and foreground and saves `lastCycleKey`.
 * SPEC.md section 2 (monthly cycle), F1 step 5.
 */
export class CycleService {
  private running: Promise<CycleRunResult> | null = null;

  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {}

  /** For app start and foreground. Does nothing until onboarding is done. */
  async run(): Promise<CycleRunResult> {
    if (!(await this.deps.settings.isOnboarded())) return { periodKey: null, inserted: 0 };
    return this.runNow();
  }

  /**
   * Runs the cycle now, onboarded or not. Onboarding and wallet create or restore call this.
   * Two calls at once share one run, so a start and a foreground event cannot race.
   */
  runNow(): Promise<CycleRunResult> {
    this.running ??= this.runOnce().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async runOnce(): Promise<CycleRunResult> {
    const now = this.deps.clock.now();
    const [lastCycleKey, wallets, totals] = await Promise.all([
      this.deps.settings.get('lastCycleKey'),
      this.repos.wallets.list({ includeArchived: true }),
      this.repos.entries.totals(),
    ]);
    const result = runCycle({ lastCycleKey, wallets, totals }, now);
    const rows = result.entries.map((draft) => this.toEntry(draft));
    const inserted = rows.length > 0 ? await this.repos.entries.insertCycle(rows, now) : 0;
    if (result.cycleKey !== lastCycleKey) await this.deps.settings.set('lastCycleKey', result.cycleKey);
    if (inserted > 0) this.deps.events.emit({ type: 'entries-changed', walletIds: [...new Set(rows.map((r) => r.walletId))] });
    return { periodKey: result.cycleKey, inserted };
  }

  private toEntry(draft: CycleDraft): Entry {
    return {
      ...draft,
      id: this.deps.ids.next(),
      status: 'confirmed',
      resolvedAt: null,
      source: 'cycle',
      verification: null,
      merchantUpiId: null,
      merchantName: null,
      merchantMcc: null,
      upiRef: null,
      smsId: null,
      note: null,
      overspend: false,
    };
  }
}
