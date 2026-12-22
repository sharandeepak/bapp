// Every write to the entries table goes through here: new debits, cycle credits and expires, the
// spend check with its one shortfall formula, and changes that apply only while an entry still has
// the status its caller read. Architecture review "Ledger writes behind one module", bugs 1, 2, 4.
import type { AttachPatch, PaymentSignalPatch, PairEntry } from '@/repositories/payment-signals';
import { DuplicateUpiRefError, EntryNotFoundError, EntryStatusChangedError, type EntryPatch } from '@/repositories/entries';
import type { Entry, EntryStatus, Paise, PeriodKey, Wallet } from '@/types/ledger';
import type { SubscriptionPatch } from '@/repositories/subscriptions';
import type { PaymentSignal } from '@/types/payments';
import type { LocalDate } from '@/types/subscriptions';

import { isOverspend, walletBalance } from './balance';
import type { CycleDraft } from './cycle-service';
import type { Repositories, ServiceDeps } from './index';

export type SpendCheck = {
  /** What the wallet has left before this spend. Below zero when already overspent. */
  available: Paise;
  /** SPEC.md A6: the spend is larger than what is left, in a wallet with a monthly amount. */
  overspend: boolean;
  /** How far short the wallet is: the amount minus what is left. 0 when there is enough or no limit. */
  shortfall: Paise;
};

/** SPEC.md A6 and F2. A wallet with no monthly amount ("Other") is never short. */
export function spendCheck(wallet: Pick<Wallet, 'monthlyAmount'>, available: Paise, amount: Paise): SpendCheck {
  const overspend = isOverspend(wallet, available, amount);
  return { available, overspend, shortfall: overspend ? amount - available : 0 };
}

/** A debit to write. Optional fields the caller leaves out are saved as null. */
export type DebitDraft = Pick<Entry, 'walletId' | 'status' | 'amount' | 'periodKey' | 'occurredAt' | 'resolvedAt' | 'source' | 'verification' | 'overspend'> &
  Partial<Pick<Entry, 'merchantUpiId' | 'merchantName' | 'merchantMcc' | 'upiRef' | 'smsId' | 'note' | 'subscription'>>;

/**
 * How a signal write ended. `seen`: the signal was saved before, by id or UPI reference.
 * `changed`: the entry no longer has the status the scan read, or was deleted since, so nothing was written.
 */
export type SignalWrite = 'saved' | 'seen' | 'changed';

/** The one module that writes ledger entries. Stateless: each service builds its own. */
export class LedgerWrites {
  constructor(
    private readonly repos: Pick<Repositories, 'entries' | 'paymentSignals' | 'subscriptions'>,
    private readonly deps: Pick<ServiceDeps, 'clock' | 'ids'>,
  ) {}

  /** The wallet's balance in `periodKey` from the ledger, checked against `amount`. */
  async checkSpend(wallet: Pick<Wallet, 'id' | 'monthlyAmount'>, amount: Paise, periodKey: PeriodKey): Promise<SpendCheck> {
    const { available } = walletBalance(await this.repos.entries.totals({ walletId: wallet.id }), wallet.id, periodKey);
    return spendCheck(wallet, available, amount);
  }

  /** Inserts a new debit. Throws `DuplicateUpiRefError` when its UPI reference is used. */
  async addDebit(draft: DebitDraft): Promise<Entry> {
    const entry = this.newDebit(draft);
    await this.repos.entries.insert(entry, this.deps.clock.now());
    return entry;
  }

  /**
   * SPEC.md section 2: inserts cycle credits and expires. A slot that is already filled is skipped.
   * Returns how many rows were written.
   */
  addCycle(drafts: CycleDraft[]): Promise<number> {
    if (drafts.length === 0) return Promise.resolve(0);
    const rows: Entry[] = drafts.map((draft) => ({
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
    }));
    return this.repos.entries.insertCycle(rows, this.deps.clock.now());
  }

  /**
   * SPEC.md F3: the debit for a saved signal, written with the signal set to `assigned` in one
   * step. Throws `SignalNotUnassignedError` when the signal left To review, and
   * `DuplicateUpiRefError` when its UPI reference is on another entry.
   */
  async assignSignal(smsId: string, draft: DebitDraft): Promise<Entry> {
    const entry = this.newDebit(draft);
    await this.repos.paymentSignals.assign(smsId, entry, this.deps.clock.now());
    return entry;
  }

  /**
   * Saves a signal matched to an entry and applies `patch` to that entry, only while its status is
   * still `expected` (the status the scan read).
   */
  async matchSignal(sms: PaymentSignal, patch: AttachPatch, expected: EntryStatus): Promise<SignalWrite> {
    try {
      return (await this.repos.paymentSignals.insertMatched(sms, patch, expected, this.deps.clock.now())) ? 'saved' : 'seen';
    } catch (error) {
      // Rule 4 at write time: a UPI reference already on an entry means this signal was seen before.
      if (error instanceof DuplicateUpiRefError) return 'seen';
      // Changed or deleted since the scan read it (a manual expense removed while signals were read).
      if (error instanceof EntryStatusChangedError || error instanceof EntryNotFoundError) return 'changed';
      throw error;
    }
  }

  /**
   * Duplicate rule: saves the second signal of a payment, linked to its partner, and fills the
   * entry only while its status is still `entry.expected`.
   */
  async pairSignal(sms: PaymentSignal, partnerPatch: PaymentSignalPatch, entry: PairEntry | null): Promise<SignalWrite> {
    try {
      return (await this.repos.paymentSignals.pair(sms, partnerPatch, entry, this.deps.clock.now())) ? 'saved' : 'seen';
    } catch (error) {
      if (error instanceof DuplicateUpiRefError) return 'seen';
      // Changed or deleted since the scan read it (a manual expense removed while signals were read).
      if (error instanceof EntryStatusChangedError || error instanceof EntryNotFoundError) return 'changed';
      throw error;
    }
  }

  /**
   * Applies `patch` only while the entry's status is `expected`. Returns false, and writes nothing,
   * when it changed since the caller read it (architecture review bug 1).
   */
  updateIf(id: string, expected: EntryStatus, patch: EntryPatch): Promise<boolean> {
    return this.repos.entries.updateIf(id, expected, patch, this.deps.clock.now());
  }

  /**
   * SPEC.md section 15: an expected charge, written with its subscription's `patch` in one step.
   * Throws `DuplicateExpectedChargeError` when that charge date has one.
   */
  async addExpectedCharge(subscriptionId: string, patch: SubscriptionPatch, draft: DebitDraft): Promise<Entry> {
    const entry = this.newDebit(draft);
    await this.repos.subscriptions.recordCharge(subscriptionId, patch, { kind: 'insert', entry }, this.deps.clock.now());
    return entry;
  }

  /** SPEC.md section 15: marks a debit already in a wallet as the charge of `chargeOn`, with the subscription's `patch` in one step. */
  linkCharge(subscriptionId: string, patch: SubscriptionPatch, entryId: string, chargeOn: LocalDate): Promise<void> {
    return this.repos.subscriptions.recordCharge(subscriptionId, patch, { kind: 'link', entryId, patch: { subscription: { id: subscriptionId, chargeOn } } }, this.deps.clock.now());
  }

  /** Soft-deletes an entry. */
  remove(id: string): Promise<void> {
    return this.repos.entries.softDelete(id, this.deps.clock.now());
  }

  private newDebit(draft: DebitDraft): Entry {
    return {
      merchantUpiId: null,
      merchantName: null,
      merchantMcc: null,
      upiRef: null,
      smsId: null,
      note: null,
      ...draft,
      id: this.deps.ids.next(),
      kind: 'debit',
    };
  }
}
