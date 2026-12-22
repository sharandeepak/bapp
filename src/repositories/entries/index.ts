import type { Entry, EntryDirection, EntryQuery, EntryStatus, EntryTotal, Page } from '@/types/ledger';

export type EntryPatch = Partial<
  Pick<Entry, 'walletId' | 'status' | 'resolvedAt' | 'verification' | 'upiRef' | 'smsId' | 'note' | 'overspend' | 'subscription'>
>;

/** A patch that leaves the status alone. A status change always goes through `updateIf`. */
export type EntryFieldsPatch = Omit<EntryPatch, 'status'>;

/**
 * Inclusive ISO 8601 bounds on `occurredAt`. Omit a field for no bound.
 * `direction` uses the same in and out split as `list` (omit for every entry).
 */
export type TotalsFilter = { walletId?: string; from?: string; to?: string; direction?: EntryDirection };

/**
 * SPEC.md section 5, rule 4: the UPI reference is already used by another entry.
 * Every implementation throws this one class so services can tell it apart from a storage failure.
 */
export class DuplicateUpiRefError extends Error {
  constructor(readonly upiRef: string) {
    super(`UPI reference ${upiRef} is already used by another entry`);
    this.name = 'DuplicateUpiRefError';
  }
}

/**
 * The entry is missing or soft-deleted. Thrown by writes that need a live entry, such as linking a
 * payment signal to it (`payment_signals.entry_id` has no foreign key).
 */
export class EntryNotFoundError extends Error {
  constructor(readonly entryId: string) {
    super(`Entry ${entryId} not found`);
    this.name = 'EntryNotFoundError';
  }
}

/**
 * Architecture review bug 1: the entry no longer has the status the caller read, so a write that
 * depends on it is refused. Thrown by writes that change an entry together with another table.
 */
export class EntryStatusChangedError extends Error {
  constructor(
    readonly entryId: string,
    readonly expected: EntryStatus,
  ) {
    super(`Entry ${entryId} is no longer ${expected}`);
    this.name = 'EntryStatusChangedError';
  }
}

/** The subscription already has an expected charge for this charge date (one may be soft-deleted). */
export class DuplicateExpectedChargeError extends Error {
  constructor(
    readonly subscriptionId: string,
    readonly chargeOn: string,
  ) {
    super(`Subscription ${subscriptionId} already has an expected charge for ${chargeOn}`);
    this.name = 'DuplicateExpectedChargeError';
  }
}

/**
 * Storage for ledger entries (SPEC.md section 3). Soft-deleted rows are never returned, but they
 * keep their `upiRef` and their cycle slot, as the unique indexes in SQLite do.
 * Each method is one atomic write, so a cloud version can map it to one server call.
 */
export interface EntriesRepository {
  get(id: string): Promise<Entry | null>;
  /**
   * SPEC.md section 3, wallet entries query. Newest first by `occurredAt`, then `id`.
   * Cancelled debits are included. `nextCursor` is null on the last page. Throws when `limit` is below 1.
   */
  list(query: EntryQuery): Promise<Page<Entry>>;
  /** Pending entries, oldest `occurredAt` first, then `id`. */
  listPending(): Promise<Entry[]>;
  /** Sums grouped by wallet, kind, status and period. Services apply the balance rules. */
  totals(filter?: TotalsFilter): Promise<EntryTotal[]>;
  /** Linked and expected charges, newest first by `occurredAt`, then `id`: one subscription's, or every one. */
  listCharges(subscriptionId?: string): Promise<Entry[]>;
  /**
   * Throws `DuplicateUpiRefError` when `upiRef` is used by another entry, and
   * `DuplicateExpectedChargeError` for a second expected charge. Throws when the id exists or the row
   * would be a second credit or expire for the same wallet and period.
   */
  insert(entry: Entry, now: string): Promise<void>;
  /**
   * Inserts cycle credits and expires in one transaction. Skips any row that would be a second
   * credit or expire for the same wallet and period. Returns how many rows were inserted.
   * Throws, and writes nothing, when a row is not a credit or expire.
   */
  insertCycle(entries: Entry[], now: string): Promise<number>;
  /**
   * Throws `EntryNotFoundError` when the id is missing, `DuplicateUpiRefError` when the new `upiRef` is used
   * by another entry, and `DuplicateExpectedChargeError` when the new link is another expected charge's.
   */
  update(id: string, patch: EntryFieldsPatch, now: string): Promise<void>;
  /**
   * Applies `patch` only while the entry's status is `expected`, checked and written in one step.
   * Returns false, and writes nothing, when the status has changed. Throws as `update` does.
   */
  updateIf(id: string, expected: EntryStatus, patch: EntryPatch, now: string): Promise<boolean>;
  /** Throws `EntryNotFoundError` when the id is missing. */
  softDelete(id: string, now: string): Promise<void>;
}
