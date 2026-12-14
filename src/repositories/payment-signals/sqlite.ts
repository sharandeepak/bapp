import { and, asc, desc, eq, gte, inArray, isNull, lte, or, type SQL } from 'drizzle-orm';

import { paymentSignals } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import { insertEntryRow, liveStatus, patchEntryRow, type Tx } from '@/repositories/entries/sqlite-tx';
import type { Entry, EntryStatus } from '@/types/ledger';
import type { PaymentSignal, PaymentSignalStatus } from '@/types/payments';
import type { UpiAppId } from '@/types/settings';
import type { SignalSource } from '@/types/signals';

import { SignalNotUnassignedError, type AttachPatch, type PaymentSignalPatch, type PaymentSignalsRepository, type PairEntry } from './index';
import { assertJoins } from './links';

const columns = {
  id: paymentSignals.id,
  receivedAt: paymentSignals.receivedAt,
  sender: paymentSignals.sender,
  amount: paymentSignals.amount,
  payeeUpiId: paymentSignals.payeeUpiId,
  payeeName: paymentSignals.payeeName,
  upiRef: paymentSignals.upiRef,
  status: paymentSignals.status,
  entryId: paymentSignals.entryId,
  source: paymentSignals.source,
  app: paymentSignals.app,
  pairedId: paymentSignals.pairedId,
  bankId: paymentSignals.bankId,
  accountLast4: paymentSignals.accountLast4,
  mailboxId: paymentSignals.mailboxId,
  messageId: paymentSignals.messageId,
};

type Row = { [K in keyof typeof columns]: (typeof paymentSignals.$inferSelect)[K] };

const toSms = (row: Row): PaymentSignal => ({ ...row, status: row.status as PaymentSignalStatus, source: row.source as SignalSource, app: row.app as UpiAppId | null });

/**
 * Payment signals in SQLite. `insertMatched`, `pair` and `assign` write `payment_signals` and `entries`
 * in one synchronous transaction, so a failure leaves both tables as they were. Entry rows go through
 * the entries repository's transaction helpers, so their guards live in one place. `entry_id` has no
 * foreign key, so every write that sets it first checks the entry is live, in the same transaction.
 */
export class SqlitePaymentSignalsRepository implements PaymentSignalsRepository {
  constructor(private readonly db: Db) {}

  async get(id: string): Promise<PaymentSignal | null> {
    const row = this.db.select(columns).from(paymentSignals).where(and(eq(paymentSignals.id, id), isNull(paymentSignals.deletedAt))).get();
    return row ? toSms(row) : null;
  }

  async insert(sms: PaymentSignal, now: string): Promise<boolean> {
    return this.db.transaction((tx) => {
      if (smsTaken(tx, sms.id)) return false;
      assertEntryLive(tx, sms.entryId);
      insertRow(tx, sms, now);
      return true;
    });
  }

  async insertMatched(sms: PaymentSignal, entryPatch: AttachPatch, expected: EntryStatus, now: string): Promise<boolean> {
    const entryId = sms.entryId;
    if (entryId === null) throw new Error(`Matched SMS ${sms.id} needs an entry id`);
    return this.db.transaction((tx) => {
      if (smsTaken(tx, sms.id)) return false;
      patchEntryRow(tx, entryId, entryPatch, now, expected);
      insertRow(tx, sms, now);
      return true;
    });
  }

  async pair(sms: PaymentSignal, partnerPatch: PaymentSignalPatch, entry: PairEntry | null, now: string): Promise<boolean> {
    const partnerId = sms.pairedId;
    if (partnerId === null) throw new Error(`Paired signal ${sms.id} needs a partner id`);
    return this.db.transaction((tx) => {
      if (smsTaken(tx, sms.id)) return false;
      const partner = tx.select({ pairedId: paymentSignals.pairedId }).from(paymentSignals).where(eq(paymentSignals.id, partnerId)).get();
      if (!partner) throw new Error(`Signal ${partnerId} not found`);
      assertJoins(sms, linkedRows(tx, [partnerId]).map(toSms));
      assertEntryLive(tx, sms.entryId);
      assertEntryLive(tx, partnerPatch.entryId);
      if (sms.entryId !== null && entry !== null) patchEntryRow(tx, sms.entryId, entry.patch, now, entry.expected);
      tx.update(paymentSignals).set({ ...partnerPatch, pairedId: partner.pairedId ?? sms.id, updatedAt: now }).where(eq(paymentSignals.id, partnerId)).run();
      insertRow(tx, sms, now);
      return true;
    });
  }

  async assign(smsId: string, entry: Entry, now: string): Promise<void> {
    this.db.transaction((tx) => {
      const row = tx.select({ status: paymentSignals.status }).from(paymentSignals).where(eq(paymentSignals.id, smsId)).get();
      if (!row) throw new Error(`Signal ${smsId} not found`);
      if (row.status !== 'unassigned') throw new SignalNotUnassignedError(smsId, row.status as PaymentSignalStatus);
      insertEntryRow(tx, entry, now);
      tx.update(paymentSignals).set({ status: 'assigned', entryId: entry.id, updatedAt: now }).where(eq(paymentSignals.id, smsId)).run();
      const linked = linkedRows(tx, [smsId]).map((s) => s.id);
      tx.update(paymentSignals).set({ entryId: entry.id, updatedAt: now }).where(and(inArray(paymentSignals.id, linked), isNull(paymentSignals.entryId))).run();
    });
  }

  async update(id: string, patch: PaymentSignalPatch, now: string): Promise<void> {
    this.db.transaction((tx) => {
      if (!smsExists(tx, id)) throw new Error(`Signal ${id} not found`);
      assertEntryLive(tx, patch.entryId);
      tx.update(paymentSignals).set({ ...patch, updatedAt: now }).where(eq(paymentSignals.id, id)).run();
    });
  }

  async listSeen(ids: string[], upiRefs: string[]): Promise<PaymentSignal[]> {
    const found = new Map<string, PaymentSignal>();
    const lookup = (where: SQL | undefined) =>
      this.db.select(columns).from(paymentSignals).where(and(where, isNull(paymentSignals.deletedAt))).all();
    for (const batch of batches(ids)) for (const row of lookup(inArray(paymentSignals.id, batch))) found.set(row.id, toSms(row));
    for (const batch of batches(upiRefs)) for (const row of lookup(inArray(paymentSignals.upiRef, batch))) found.set(row.id, toSms(row));
    return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  async listLinked(ids: string[]): Promise<PaymentSignal[]> {
    return linkedRows(this.db, ids)
      .map(toSms)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  async listReceivedBetween(from: string, to: string): Promise<PaymentSignal[]> {
    return this.db
      .select(columns)
      .from(paymentSignals)
      .where(and(gte(paymentSignals.receivedAt, from), lte(paymentSignals.receivedAt, to), isNull(paymentSignals.deletedAt)))
      .orderBy(asc(paymentSignals.receivedAt), asc(paymentSignals.id))
      .all()
      .map(toSms);
  }

  async listByStatus(status: PaymentSignalStatus): Promise<PaymentSignal[]> {
    return this.db
      .select(columns)
      .from(paymentSignals)
      .where(and(eq(paymentSignals.status, status), isNull(paymentSignals.deletedAt)))
      .orderBy(desc(paymentSignals.receivedAt), desc(paymentSignals.id))
      .all()
      .map(toSms);
  }
}

/** SQLite caps bound variables per statement; 500 stays well under every build's limit. */
const BATCH = 500;

function batches(values: string[]): string[][] {
  const unique = [...new Set(values)];
  const out: string[][] = [];
  for (let i = 0; i < unique.length; i += BATCH) out.push(unique.slice(i, i + BATCH));
  return out;
}

/**
 * The rows in `ids` and every row linked to them through `paired_id`, either way: a payment has at
 * most one signal per source, so this takes a few rounds. Each id is asked once: a round looks up
 * only ids no earlier round asked. `paired_id` has no index; a round scans the table, which is
 * small and device-only.
 */
function linkedRows(tx: Tx | Db, ids: string[]): Row[] {
  const found = new Map<string, Row>();
  const asked = new Set<string>();
  let frontier = [...new Set(ids)];
  while (frontier.length > 0) {
    for (const id of frontier) asked.add(id);
    const next = new Set<string>();
    for (const batch of batches(frontier)) {
      const rows = tx
        .select(columns)
        .from(paymentSignals)
        .where(and(or(inArray(paymentSignals.id, batch), inArray(paymentSignals.pairedId, batch)), isNull(paymentSignals.deletedAt)))
        .all();
      for (const row of rows) {
        if (found.has(row.id)) continue;
        found.set(row.id, row);
        next.add(row.id);
        if (row.pairedId !== null) next.add(row.pairedId);
      }
    }
    frontier = [...next].filter((id) => !asked.has(id));
  }
  return [...found.values()];
}

function smsExists(tx: Tx, id: string): boolean {
  return tx.select({ id: paymentSignals.id }).from(paymentSignals).where(eq(paymentSignals.id, id)).get() !== undefined;
}

/** Throws `EntryNotFoundError` when `entryId` names no live entry. Null or absent links nothing. */
function assertEntryLive(tx: Tx, entryId: string | null | undefined): void {
  if (entryId) liveStatus(tx, entryId);
}

/** A saved row that is not `held`. A held row is replaced by the next write for its id. */
function smsTaken(tx: Tx, id: string): boolean {
  const row = tx.select({ status: paymentSignals.status }).from(paymentSignals).where(eq(paymentSignals.id, id)).get();
  return row !== undefined && row.status !== 'held';
}

/** Inserts `sms`, or replaces the held row with its id, keeping that row's `created_at`. */
function insertRow(tx: Tx, sms: PaymentSignal, now: string): void {
  tx.insert(paymentSignals)
    .values({ ...sms, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: paymentSignals.id, set: { ...sms, updatedAt: now } })
    .run();
}
