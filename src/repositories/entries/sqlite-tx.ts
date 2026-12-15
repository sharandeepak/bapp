// Entry writes inside a Drizzle transaction. The entries repository uses them, and so does every
// repository that writes an entry together with its own table (payment-signals), so the guards live once.
import { and, eq, isNull, ne } from 'drizzle-orm';

import { entries } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import type { Entry, EntryStatus } from '@/types/ledger';

import { DuplicateUpiRefError, EntryNotFoundError, EntryStatusChangedError, type EntryPatch } from './index';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** A write a caller may also make: the entry patch, plus a payee UPI ID a second signal fills in. */
export type EntryRowPatch = EntryPatch & Partial<Pick<Entry, 'merchantUpiId'>>;

/** The partial unique index on `upi_ref` counts soft-deleted rows too, so this check does as well. */
export function assertUpiRefFree(tx: Tx, upiRef: string | null | undefined, id: string): void {
  if (!upiRef) return;
  const used = tx.select({ id: entries.id }).from(entries).where(and(eq(entries.upiRef, upiRef), ne(entries.id, id))).get();
  if (used) throw new DuplicateUpiRefError(upiRef);
}

/** Throws `DuplicateUpiRefError` when `upiRef` is used, and on a duplicate id or cycle slot (the indexes). */
export function insertEntryRow(tx: Tx, entry: Entry, now: string): void {
  assertUpiRefFree(tx, entry.upiRef, entry.id);
  tx.insert(entries).values({ ...entry, createdAt: now, updatedAt: now }).run();
}

/** The live entry's status. Throws `EntryNotFoundError` when the id is missing or soft-deleted. */
export function liveStatus(tx: Tx, id: string): EntryStatus {
  const found = tx.select({ status: entries.status }).from(entries).where(and(eq(entries.id, id), isNull(entries.deletedAt))).get();
  if (!found) throw new EntryNotFoundError(id);
  return found.status as EntryStatus;
}

/**
 * Patches a live entry. With `expected`, throws `EntryStatusChangedError`, before writing, when its
 * status differs. Throws `EntryNotFoundError` when the id is missing and `DuplicateUpiRefError` when `upiRef` is used.
 */
export function patchEntryRow(tx: Tx, id: string, patch: EntryRowPatch, now: string, expected?: EntryStatus): void {
  const status = liveStatus(tx, id);
  if (expected !== undefined && status !== expected) throw new EntryStatusChangedError(id, expected);
  assertUpiRefFree(tx, patch.upiRef, id);
  tx.update(entries).set({ ...patch, updatedAt: now }).where(eq(entries.id, id)).run();
}
