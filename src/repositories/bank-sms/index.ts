import type { EntryPatch } from '@/repositories/entries';
import type { Entry } from '@/types/ledger';
import type { BankSms, BankSmsStatus } from '@/types/payments';

export type BankSmsPatch = Partial<Pick<BankSms, 'status' | 'entryId'>>;

/**
 * Parsed bank debit SMS (SPEC.md section 3, `bank_sms`). Device only, never synced.
 * The two methods that also write `entries` run in one transaction (one SMS, one entry).
 */
export interface BankSmsRepository {
  get(id: string): Promise<BankSms | null>;
  /** Saves an SMS that touches no entry (`unassigned`, `ignored`). Returns false, and writes nothing, when the id exists. */
  insert(sms: BankSms, now: string): Promise<boolean>;
  /**
   * SPEC.md section 5, SMS matches: saves `sms` (status `matched`, `entryId` set) and applies
   * `entryPatch` to that entry, in one transaction. Returns false, and writes nothing, when the SMS id
   * exists. Throws, and writes nothing, when the entry is missing or `DuplicateUpiRefError` when the
   * patch's `upiRef` is used by another entry.
   */
  insertMatched(sms: BankSms, entryPatch: EntryPatch, now: string): Promise<boolean>;
  /**
   * SPEC.md F3, assign to wallet: inserts `entry` and sets the SMS to `assigned` with that entry id,
   * in one transaction. Throws, and writes nothing, when the SMS is missing or the insert fails.
   */
  assign(smsId: string, entry: Entry, now: string): Promise<void>;
  update(id: string, patch: BankSmsPatch, now: string): Promise<void>;
  /**
   * SPEC.md section 12, same SMS read twice: saved SMS whose id is in `ids` or whose UPI reference
   * is in `upiRefs`, ordered by id. One lookup for a whole inbox read.
   */
  listSeen(ids: string[], upiRefs: string[]): Promise<BankSms[]>;
  /** Newest `receivedAt` first, then `id`. */
  listByStatus(status: BankSmsStatus): Promise<BankSms[]>;
}
