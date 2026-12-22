// SPEC.md section 3 (wallet entries query), F4 (wallet detail), F5 (entry detail), F6 (add expense),
// section 5 (pending banner), design/README.md (Activity tab across wallets).
import { dayEnd, dayKeyOf, dayStart, periodEnd, periodKeyOf, periodStart, previousPeriodKey } from '@/lib/period';
import { ENTRY_PAGE_SIZE, type Entry, type EntryDirection, type Page, type Paise, type Wallet } from '@/types/ledger';

import type { Repositories, ServiceDeps } from './index';
import { LedgerWrites } from './ledger-writes';
import { strongerVerification } from './signal-dedup';

export type LedgerErrorCode = 'invalid' | 'not-found' | 'not-allowed';

/** A ledger rule was broken. `message` is written for the screen. */
export class LedgerError extends Error {
  constructor(
    readonly code: LedgerErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LedgerError';
  }
}

const ENTRY_NOT_FOUND = "This entry doesn't exist any more.";
const WALLET_NOT_FOUND = "This wallet doesn't exist any more.";
const NOTE_LIMIT = 100;
const HOUR = 60 * 60 * 1000;

/** SPEC.md F4 date filter. Custom days are local "2026-12-05", both inclusive. */
export type DateRange =
  | { preset: 'this-month' }
  | { preset: 'last-month' }
  | { preset: 'last-3-months' }
  | { preset: 'custom'; from: string; to: string };

export type EntryFilter = {
  /** Omit for every wallet (the Activity tab). */
  walletId?: string;
  direction: EntryDirection;
  range: DateRange;
};

export type EntryTag = 'pending' | 'verified' | 'not-verified' | 'cancelled' | 'overspend';

/** An entry with what a row shows: the signed amount and its status tags. */
export type EntryRow = Entry & { signedAmount: Paise; tags: EntryTag[] };

export type EntryActions = { canCancel: boolean; canMarkPaid: boolean; canRefund: boolean; canMove: boolean; canDelete: boolean };

export type EntryDetail = { entry: EntryRow; wallet: Wallet; actions: EntryActions };

export type FlowTotals = { in: Paise; out: Paise };

export type AddExpenseInput = {
  walletId: string;
  amount: Paise;
  note?: string | null;
  /** Local day "2026-12-05". Today when omitted. */
  day?: string | null;
  /** A6: record the spend even when the wallet does not have enough. */
  payAnyway?: boolean;
};

export type AddExpenseResult =
  | { status: 'added'; entry: EntryRow }
  /**
   * Nothing was saved. Ask "Pay anyway", then call again with `payAnyway`. `overspendBy` is how far
   * below zero "Pay anyway" takes the wallet (amount minus available).
   */
  | { status: 'not-enough'; available: Paise; shortfall: Paise; overspendBy: Paise };

/** Inclusive ISO bounds for a date filter, in the device's time zone. Throws `LedgerError('invalid')`. */
export function rangeBounds(range: DateRange, now: string): { from: string; to: string } {
  const current = periodKeyOf(now);
  switch (range.preset) {
    case 'this-month':
      return { from: periodStart(current), to: periodEnd(current) };
    case 'last-month': {
      const last = previousPeriodKey(current);
      return { from: periodStart(last), to: periodEnd(last) };
    }
    case 'last-3-months':
      return { from: periodStart(previousPeriodKey(previousPeriodKey(current))), to: periodEnd(current) };
    case 'custom': {
      let bounds: { from: string; to: string };
      try {
        bounds = { from: dayStart(range.from), to: dayEnd(range.to) };
      } catch {
        throw new LedgerError('invalid', 'Pick a valid date range.');
      }
      if (bounds.from > bounds.to) throw new LedgerError('invalid', 'The start date is after the end date.');
      return bounds;
    }
  }
}

/** Credits add, debits and expires subtract, adjusts keep their sign. */
export function signedAmount(entry: Entry): Paise {
  if (entry.kind === 'credit' || entry.kind === 'adjust') return entry.amount;
  return -entry.amount;
}

/** SPEC.md F4 row tags: Pending, Not verified, Cancelled, Overspend; design adds Verified. */
export function entryTags(entry: Entry): EntryTag[] {
  if (entry.status === 'cancelled') return ['cancelled'];
  const tags: EntryTag[] = [];
  if (entry.status === 'pending') tags.push('pending');
  else if (entry.verification === 'sms' || entry.verification === 'email') tags.push('verified');
  else if (entry.verification === 'auto') tags.push('not-verified');
  if (entry.overspend) tags.push('overspend');
  return tags;
}

/**
 * SPEC.md F5: pending can be cancelled; a confirmed debit moved or refunded; a manual entry, or an expected
 * subscription charge, deleted.
 * A pending or cancelled debit can be marked as paid, for a payment that went through without a
 * matching bank SMS, or one cancelled by mistake.
 */
export function entryActions(entry: Entry): EntryActions {
  const debit = entry.kind === 'debit';
  const confirmed = debit && entry.status === 'confirmed';
  return {
    canCancel: debit && entry.status === 'pending',
    canMarkPaid: debit && (entry.status === 'pending' || entry.status === 'cancelled'),
    canRefund: confirmed,
    canMove: confirmed,
    // An expected charge is bapp's guess from the plan, so you can remove one that never happened.
    canDelete: entry.source === 'manual' || entry.source === 'subscription',
  };
}

const toRow = (entry: Entry): EntryRow => ({ ...entry, signedAmount: signedAmount(entry), tags: entryTags(entry) });

/**
 * Entry lists, flow totals, add expense, cancel, mark paid, refund, move and delete.
 * Every write emits `entries-changed` with the wallets it touched.
 */
export class LedgerService {
  private readonly writes: LedgerWrites;

  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {
    this.writes = new LedgerWrites(repos, deps);
  }

  /** SPEC.md section 3: newest first, cancelled included, 50 a page. Pass `nextCursor` for the next page. */
  async listEntries(filter: EntryFilter, cursor: string | null = null): Promise<Page<EntryRow>> {
    const bounds = rangeBounds(filter.range, this.deps.clock.now());
    const page = await this.repos.entries.list({ walletId: filter.walletId, direction: filter.direction, ...bounds, limit: ENTRY_PAGE_SIZE, cursor });
    return { items: page.items.map(toRow), nextCursor: page.nextCursor };
  }

  /**
   * SPEC.md F4 summary: total in and total out for the filter's wallet and range. The direction is
   * ignored, so the summary shows both. Cancelled entries never count.
   */
  async flowTotals(filter: Omit<EntryFilter, 'direction'> & { direction?: EntryDirection }): Promise<FlowTotals> {
    const bounds = rangeBounds(filter.range, this.deps.clock.now());
    const [ins, outs] = await Promise.all([
      this.repos.entries.totals({ walletId: filter.walletId, ...bounds, direction: 'in' }),
      this.repos.entries.totals({ walletId: filter.walletId, ...bounds, direction: 'out' }),
    ]);
    const sum = (rows: typeof ins) => rows.filter((t) => t.status !== 'cancelled').reduce((total, t) => total + Math.abs(t.amount), 0);
    return { in: sum(ins), out: sum(outs) };
  }

  /** SPEC.md F5. Throws `LedgerError('not-found')`. */
  async getEntry(id: string): Promise<EntryDetail> {
    const entry = await this.mustGetEntry(id);
    const wallet = await this.repos.wallets.get(entry.walletId);
    if (!wallet) throw new LedgerError('not-found', WALLET_NOT_FOUND);
    return { entry: toRow(entry), wallet, actions: entryActions(entry) };
  }

  /** Pending payments, oldest first, for the pending banner. One wallet when `walletId` is given. */
  async listPending(walletId?: string): Promise<EntryRow[]> {
    const pending = await this.repos.entries.listPending();
    return pending.filter((e) => !walletId || e.walletId === walletId).map(toRow);
  }

  /**
   * SPEC.md F6: a confirmed manual debit, today or any earlier day this month. A wallet with a
   * monthly amount that has too little returns `not-enough` unless `payAnyway`, which records an overspend (A6).
   */
  async addExpense(input: AddExpenseInput): Promise<AddExpenseResult> {
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new LedgerError('invalid', 'Enter an amount.');
    const note = input.note?.trim() || null;
    if (note && note.length > NOTE_LIMIT) throw new LedgerError('invalid', `Keep the note to ${NOTE_LIMIT} characters.`);
    const now = this.deps.clock.now();
    const today = dayKeyOf(now);
    const day = input.day ?? today;
    const occurredAt = day === today ? now : this.noonOf(day, now);

    const wallet = await this.repos.wallets.get(input.walletId);
    if (!wallet) throw new LedgerError('not-found', WALLET_NOT_FOUND);
    if (wallet.archivedAt !== null) throw new LedgerError('not-allowed', 'This wallet is archived.');

    const periodKey = periodKeyOf(now);
    const { available, overspend, shortfall } = await this.writes.checkSpend(wallet, input.amount, periodKey);
    if (overspend && !input.payAnyway) return { status: 'not-enough', available, shortfall, overspendBy: shortfall };

    const entry = await this.writes.addDebit({
      walletId: wallet.id,
      status: 'confirmed',
      amount: input.amount,
      periodKey,
      occurredAt,
      resolvedAt: now,
      source: 'manual',
      verification: 'manual',
      note,
      overspend,
    });
    this.deps.events.emit({ type: 'entries-changed', walletIds: [wallet.id] });
    return { status: 'added', entry: toRow(entry) };
  }

  /** SPEC.md section 5: payment failed in the UPI app. The money returns to the wallet. */
  async cancelPending(id: string): Promise<void> {
    const entry = await this.mustGetEntry(id);
    const notAllowed = new LedgerError('not-allowed', 'Only a pending payment can be cancelled.');
    if (!entryActions(entry).canCancel) throw notAllowed;
    // A scan may confirm it between the read and this write; then the cancel is refused.
    if (!(await this.writes.updateIf(id, 'pending', { status: 'cancelled', resolvedAt: this.deps.clock.now() }))) throw notAllowed;
    this.deps.events.emit({ type: 'entries-changed', walletIds: [entry.walletId] });
  }

  /**
   * Confirms a pending or cancelled debit you know was paid. It keeps its bank SMS or notification
   * proof when it has one, else `verification: 'manual'`. A cancelled one counts again and is an overspend when
   * the wallet no longer has enough.
   */
  async markPaid(id: string): Promise<void> {
    const entry = await this.mustGetEntry(id);
    const notAllowed = new LedgerError('not-allowed', 'Only a pending or cancelled payment can be marked as paid.');
    if (!entryActions(entry).canMarkPaid) throw notAllowed;
    let overspend = entry.overspend;
    if (entry.status === 'cancelled') {
      const wallet = await this.repos.wallets.get(entry.walletId);
      if (!wallet) throw new LedgerError('not-found', WALLET_NOT_FOUND);
      overspend = (await this.writes.checkSpend(wallet, entry.amount, entry.periodKey)).overspend;
    }
    // Verification only rises: a bank SMS or UPI app notification stays the proof.
    const verification = strongerVerification(entry.verification, 'manual');
    const patch = { status: 'confirmed', verification, resolvedAt: this.deps.clock.now(), overspend } as const;
    if (!(await this.writes.updateIf(id, entry.status, patch))) throw notAllowed;
    this.deps.events.emit({ type: 'entries-changed', walletIds: [entry.walletId] });
  }

  /** SPEC.md F5: a refunded payment becomes cancelled, so it no longer counts. */
  async markRefunded(id: string): Promise<void> {
    const entry = await this.mustGetEntry(id);
    const notAllowed = new LedgerError('not-allowed', 'Only a paid expense can be marked as refunded.');
    if (!entryActions(entry).canRefund) throw notAllowed;
    if (!(await this.writes.updateIf(id, 'confirmed', { status: 'cancelled' }))) throw notAllowed;
    this.deps.events.emit({ type: 'entries-changed', walletIds: [entry.walletId] });
  }

  /** SPEC.md F5: move a confirmed debit to another active wallet. Its period stays. */
  async moveToWallet(id: string, walletId: string): Promise<void> {
    const entry = await this.mustGetEntry(id);
    const notAllowed = new LedgerError('not-allowed', 'Only a paid expense can be moved.');
    if (!entryActions(entry).canMove) throw notAllowed;
    const target = await this.repos.wallets.get(walletId);
    if (!target) throw new LedgerError('not-found', WALLET_NOT_FOUND);
    if (target.archivedAt !== null) throw new LedgerError('not-allowed', 'That wallet is archived.');
    if (target.id === entry.walletId) throw new LedgerError('not-allowed', "It's already in that wallet.");
    if (!(await this.writes.updateIf(id, 'confirmed', { walletId }))) throw notAllowed;
    this.deps.events.emit({ type: 'entries-changed', walletIds: [entry.walletId, walletId] });
  }

  /** SPEC.md F5: soft-deletes an entry added by hand. */
  async deleteManual(id: string): Promise<void> {
    const entry = await this.mustGetEntry(id);
    if (!entryActions(entry).canDelete) throw new LedgerError('not-allowed', 'Only an expense you added by hand can be deleted.');
    await this.writes.remove(id);
    this.deps.events.emit({ type: 'entries-changed', walletIds: [entry.walletId] });
  }

  private async mustGetEntry(id: string): Promise<Entry> {
    const entry = await this.repos.entries.get(id);
    if (!entry) throw new LedgerError('not-found', ENTRY_NOT_FOUND);
    return entry;
  }

  /** Local noon of an earlier day this month, so a back-dated expense shows a neutral time. */
  private noonOf(day: string, now: string): string {
    let start: string;
    try {
      start = dayStart(day);
    } catch {
      throw new LedgerError('invalid', 'Pick a valid date.');
    }
    if (periodKeyOf(start) !== periodKeyOf(now)) throw new LedgerError('invalid', 'Pick a day in this month.');
    if (day > dayKeyOf(now)) throw new LedgerError('invalid', 'Pick today or an earlier day.');
    return new Date(Date.parse(start) + 12 * HOUR).toISOString();
  }
}
