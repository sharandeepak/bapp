import type { Entry, EntryDirection, EntryQuery, EntryTotal, Page } from '@/types/ledger';

export type EntryPatch = Partial<
  Pick<Entry, 'walletId' | 'status' | 'resolvedAt' | 'verification' | 'upiRef' | 'smsId' | 'note' | 'overspend'>
>;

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
  /**
   * Throws `DuplicateUpiRefError` when `upiRef` is used by another entry. Throws when the id exists
   * or the row would be a second credit or expire for the same wallet and period.
   */
  insert(entry: Entry, now: string): Promise<void>;
  /**
   * Inserts cycle credits and expires in one transaction. Skips any row that would be a second
   * credit or expire for the same wallet and period. Returns how many rows were inserted.
   * Throws, and writes nothing, when a row is not a credit or expire.
   */
  insertCycle(entries: Entry[], now: string): Promise<number>;
  /** Throws when the id is missing, and `DuplicateUpiRefError` when the new `upiRef` is used by another entry. */
  update(id: string, patch: EntryPatch, now: string): Promise<void>;
  /** Throws when the id is missing. */
  softDelete(id: string, now: string): Promise<void>;
}
