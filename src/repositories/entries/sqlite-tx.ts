// Entry writes inside a Drizzle transaction. The entries repository uses them, and so does every
// repository that writes an entry together with its own table (payment-signals), so the guards live once.
import { and, eq, isNull, ne } from 'drizzle-orm';

import { entries } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import type { Entry, EntryStatus } from '@/types/ledger';

import { DuplicateExpectedChargeError, DuplicateUpiRefError, EntryNotFoundError, EntryStatusChangedError, type EntryPatch } from './index';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** A write a caller may also make: the entry patch, plus a payee UPI ID a second signal fills in. */
export type EntryRowPatch = EntryPatch & Partial<Pick<Entry, 'merchantUpiId'>>;

/** The partial unique index on `upi_ref` counts soft-deleted rows too, so this check does as well. */
export function assertUpiRefFree(tx: Tx, upiRef: string | null | undefined, id: string): void {
  if (!upiRef) return;
  const used = tx.select({ id: entries.id }).from(entries).where(and(eq(entries.upiRef, upiRef), ne(entries.id, id))).get();
  if (used) throw new DuplicateUpiRefError(upiRef);
}

/** One expected charge per charge date. Counts soft-deleted rows, as the partial unique index does. */
function assertExpectedFree(tx: Tx, entry: Pick<Entry, 'id' | 'source' | 'subscription'>): void {
  if (entry.source !== 'subscription' || !entry.subscription) return;
  const { id, chargeOn } = entry.subscription;
  const used = tx
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.source, 'subscription'), eq(entries.subscriptionId, id), eq(entries.subscriptionChargeOn, chargeOn), ne(entries.id, entry.id)))
    .get();
  if (used) throw new DuplicateExpectedChargeError(id, chargeOn);
}

/** The two columns a charge link is stored in. */
const linkColumns = (link: Entry['subscription']) => ({ subscriptionId: link?.id ?? null, subscriptionChargeOn: link?.chargeOn ?? null });

/**
 * Throws `DuplicateUpiRefError` when `upiRef` is used, `DuplicateExpectedChargeError` for a second
 * expected charge, and on a duplicate id or cycle slot (the indexes).
 */
export function insertEntryRow(tx: Tx, entry: Entry, now: string): void {
  assertUpiRefFree(tx, entry.upiRef, entry.id);
  assertExpectedFree(tx, entry);
  const { subscription, ...row } = entry;
  tx.insert(entries).values({ ...row, ...linkColumns(subscription), createdAt: now, updatedAt: now }).run();
}

/** The live entry's status. Throws `EntryNotFoundError` when the id is missing or soft-deleted. */
export function liveStatus(tx: Tx, id: string): EntryStatus {
  const found = tx.select({ status: entries.status }).from(entries).where(and(eq(entries.id, id), isNull(entries.deletedAt))).get();
  if (!found) throw new EntryNotFoundError(id);
  return found.status as EntryStatus;
}

/**
 * Patches a live entry. With `expected`, throws `EntryStatusChangedError`, before writing, when its
 * status differs. Throws `EntryNotFoundError` when the id is missing, `DuplicateUpiRefError` when `upiRef`
 * is used, and `DuplicateExpectedChargeError` when an expected charge moves to a taken charge date.
 */
export function patchEntryRow(tx: Tx, id: string, patch: EntryRowPatch, now: string, expected?: EntryStatus): void {
  const status = liveStatus(tx, id);
  if (expected !== undefined && status !== expected) throw new EntryStatusChangedError(id, expected);
  assertUpiRefFree(tx, patch.upiRef, id);
  const { subscription, ...row } = patch;
  if (subscription) {
    const { source } = tx.select({ source: entries.source }).from(entries).where(eq(entries.id, id)).get()!;
    assertExpectedFree(tx, { id, source: source as Entry['source'], subscription });
  }
  tx.update(entries).set({ ...row, ...(subscription === undefined ? null : linkColumns(subscription)), updatedAt: now }).where(eq(entries.id, id)).run();
}
