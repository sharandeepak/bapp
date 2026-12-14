import type { EntryPatch } from '@/repositories/entries';
import type { Entry, EntryStatus } from '@/types/ledger';
import type { PaymentSignal, PaymentSignalStatus } from '@/types/payments';

/** SPEC.md F3, architecture review bug 4: only a signal still in To review can be assigned. */
export class SignalNotUnassignedError extends Error {
  constructor(
    readonly smsId: string,
    readonly status: PaymentSignalStatus,
  ) {
    super(`Signal ${smsId} is ${status}, not waiting in To review`);
    this.name = 'SignalNotUnassignedError';
  }
}

export type PaymentSignalPatch = Partial<Pick<PaymentSignal, 'status' | 'entryId' | 'pairedId' | 'upiRef' | 'payeeUpiId' | 'payeeName'>>;

/** What a second signal for the same payment writes to its entry: verification, and missing reference or payee UPI ID. */
export type AttachPatch = EntryPatch & Partial<Pick<Entry, 'merchantUpiId'>>;

/** The entry write of `pair`: `patch`, applied only while the entry's status is still `expected`. */
export type PairEntry = { patch: AttachPatch; expected: EntryStatus };

/**
 * Payment signals: parsed bank debit SMS and UPI app notifications (SPEC.md section 3, `payment_signals`).
 * Device only, never synced. Methods that also write `entries` run in one transaction.
 */
export interface PaymentSignalsRepository {
  get(id: string): Promise<PaymentSignal | null>;
  /**
   * Saves a signal that touches no entry (`unassigned`, `ignored`, `held`). Returns false, and
   * writes nothing, when the id exists. A `held` row is the exception in this method,
   * `insertMatched` and `pair`: the write replaces it, so Track places a held debit (SPEC.md
   * section 5, new account found).
   */
  insert(sms: PaymentSignal, now: string): Promise<boolean>;
  /**
   * SPEC.md section 5, SMS matches: saves `sms` (status `matched`, `entryId` set) and applies
   * `entryPatch` to that entry, in one transaction, only while the entry's status is still
   * `expected`. Returns false, and writes nothing, when the SMS id exists. Throws, and writes
   * nothing, when the entry is missing, `EntryStatusChangedError` when its status is no longer
   * `expected`, or `DuplicateUpiRefError` when the patch's `upiRef` is used by another entry.
   */
  insertMatched(sms: PaymentSignal, entryPatch: AttachPatch, expected: EntryStatus, now: string): Promise<boolean>;
  /**
   * Duplicate rule: saves `sms`, a later signal of a payment, linked to its partner by
   * `sms.pairedId`. A partner with no link yet links back; a partner already paired keeps its link,
   * so a payment's signals (up to one per source) stay linked through `paired_id` either way. The
   * partner may already point at `sms` (a held debit placed again: its held row is replaced).
   * Applies `partnerPatch` to the partner and, when `sms.entryId` and `entry` are set,
   * `entry.patch` to that entry. One transaction. Returns false, and writes nothing, when the id
   * exists. Throws, and writes nothing, when the partner or entry is missing, a signal linked to the
   * partner is missing or has `sms`'s source, `EntryStatusChangedError` when the entry's status is no
   * longer `entry.expected`, or `DuplicateUpiRefError` when the patch's `upiRef` is used by another entry.
   */
  pair(sms: PaymentSignal, partnerPatch: PaymentSignalPatch, entry: PairEntry | null, now: string): Promise<boolean>;
  /**
   * SPEC.md F3, assign to wallet: inserts `entry` and sets the SMS to `assigned` with that entry id,
   * in one transaction. Every signal linked to it (duplicate rule), when it has no entry yet, gets
   * the same entry id, so all signals of one payment point at its one entry. Throws, and writes
   * nothing, when the SMS is missing, `SignalNotUnassignedError` when it is not `unassigned`, or
   * when the insert fails.
   */
  assign(smsId: string, entry: Entry, now: string): Promise<void>;
  update(id: string, patch: PaymentSignalPatch, now: string): Promise<void>;
  /**
   * SPEC.md section 12, same SMS read twice: saved signals whose id is in `ids` or whose UPI
   * reference is in `upiRefs`, ordered by id. One lookup for a whole read.
   */
  listSeen(ids: string[], upiRefs: string[]): Promise<PaymentSignal[]>;
  /**
   * Duplicate rule with three sources: the signals in `ids` and every signal linked to them
   * through `paired_id`, either way, ordered by id. One payment has at most one signal per source.
   */
  listLinked(ids: string[]): Promise<PaymentSignal[]>;
  /** Signals that arrived between `from` and `to` (inclusive), any status, oldest first, then id. */
  listReceivedBetween(from: string, to: string): Promise<PaymentSignal[]>;
  /** Newest `receivedAt` first, then `id`. */
  listByStatus(status: PaymentSignalStatus): Promise<PaymentSignal[]>;
}
