import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, type SQL } from 'drizzle-orm';

import { bankSms, entries } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import { DuplicateUpiRefError } from '@/repositories/entries';
import type { Entry } from '@/types/ledger';
import type { BankSms, BankSmsStatus } from '@/types/payments';
import type { UpiAppId } from '@/types/settings';
import type { SignalSource } from '@/types/signals';

import type { AttachPatch, BankSmsPatch, BankSmsRepository } from './index';

const columns = {
  id: bankSms.id,
  receivedAt: bankSms.receivedAt,
  sender: bankSms.sender,
  amount: bankSms.amount,
  payeeUpiId: bankSms.payeeUpiId,
  payeeName: bankSms.payeeName,
  upiRef: bankSms.upiRef,
  status: bankSms.status,
  entryId: bankSms.entryId,
  source: bankSms.source,
  app: bankSms.app,
  pairedId: bankSms.pairedId,
};

type Row = { [K in keyof typeof columns]: (typeof bankSms.$inferSelect)[K] };
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const toSms = (row: Row): BankSms => ({ ...row, status: row.status as BankSmsStatus, source: row.source as SignalSource, app: row.app as UpiAppId | null });

/**
 * Bank SMS in SQLite. `insertMatched` and `assign` write `bank_sms` and `entries` in one
 * synchronous transaction, so a failure leaves both tables as they were.
 */
export class SqliteBankSmsRepository implements BankSmsRepository {
  constructor(private readonly db: Db) {}

  async get(id: string): Promise<BankSms | null> {
    const row = this.db.select(columns).from(bankSms).where(and(eq(bankSms.id, id), isNull(bankSms.deletedAt))).get();
    return row ? toSms(row) : null;
  }

  async insert(sms: BankSms, now: string): Promise<boolean> {
    return this.db.transaction((tx) => {
      if (smsExists(tx, sms.id)) return false;
      insertRow(tx, sms, now);
      return true;
    });
  }

  async insertMatched(sms: BankSms, entryPatch: AttachPatch, now: string): Promise<boolean> {
    const entryId = sms.entryId;
    if (entryId === null) throw new Error(`Matched SMS ${sms.id} needs an entry id`);
    return this.db.transaction((tx) => {
      if (smsExists(tx, sms.id)) return false;
      patchEntry(tx, entryId, entryPatch, now);
      insertRow(tx, sms, now);
      return true;
    });
  }

  async pair(sms: BankSms, partnerPatch: BankSmsPatch, entryPatch: AttachPatch | null, now: string): Promise<boolean> {
    const partnerId = sms.pairedId;
    if (partnerId === null) throw new Error(`Paired signal ${sms.id} needs a partner id`);
    return this.db.transaction((tx) => {
      if (smsExists(tx, sms.id)) return false;
      const partner = tx.select({ pairedId: bankSms.pairedId }).from(bankSms).where(eq(bankSms.id, partnerId)).get();
      if (!partner) throw new Error(`Signal ${partnerId} not found`);
      if (partner.pairedId !== null) throw new Error(`Signal ${partnerId} is already paired`);
      if (sms.entryId !== null && entryPatch !== null) patchEntry(tx, sms.entryId, entryPatch, now);
      tx.update(bankSms).set({ ...partnerPatch, pairedId: sms.id, updatedAt: now }).where(eq(bankSms.id, partnerId)).run();
      insertRow(tx, sms, now);
      return true;
    });
  }

  async assign(smsId: string, entry: Entry, now: string): Promise<void> {
    this.db.transaction((tx) => {
      const row = tx.select({ pairedId: bankSms.pairedId }).from(bankSms).where(eq(bankSms.id, smsId)).get();
      if (!row) throw new Error(`Bank SMS ${smsId} not found`);
      if (entry.upiRef !== null) assertRefFree(tx, entry.upiRef, entry.id);
      tx.insert(entries).values({ ...entry, createdAt: now, updatedAt: now }).run();
      tx.update(bankSms).set({ status: 'assigned', entryId: entry.id, updatedAt: now }).where(eq(bankSms.id, smsId)).run();
      if (row.pairedId !== null) {
        tx.update(bankSms).set({ entryId: entry.id, updatedAt: now }).where(and(eq(bankSms.id, row.pairedId), isNull(bankSms.entryId))).run();
      }
    });
  }

  async update(id: string, patch: BankSmsPatch, now: string): Promise<void> {
    this.db.transaction((tx) => {
      if (!smsExists(tx, id)) throw new Error(`Bank SMS ${id} not found`);
      tx.update(bankSms).set({ ...patch, updatedAt: now }).where(eq(bankSms.id, id)).run();
    });
  }

  async listSeen(ids: string[], upiRefs: string[]): Promise<BankSms[]> {
    const found = new Map<string, BankSms>();
    const lookup = (where: SQL | undefined) =>
      this.db.select(columns).from(bankSms).where(and(where, isNull(bankSms.deletedAt))).all();
    for (const batch of batches(ids)) for (const row of lookup(inArray(bankSms.id, batch))) found.set(row.id, toSms(row));
    for (const batch of batches(upiRefs)) for (const row of lookup(inArray(bankSms.upiRef, batch))) found.set(row.id, toSms(row));
    return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  async listReceivedBetween(from: string, to: string): Promise<BankSms[]> {
    return this.db
      .select(columns)
      .from(bankSms)
      .where(and(gte(bankSms.receivedAt, from), lte(bankSms.receivedAt, to), isNull(bankSms.deletedAt)))
      .orderBy(asc(bankSms.receivedAt), asc(bankSms.id))
      .all()
      .map(toSms);
  }

  async listByStatus(status: BankSmsStatus): Promise<BankSms[]> {
    return this.db
      .select(columns)
      .from(bankSms)
      .where(and(eq(bankSms.status, status), isNull(bankSms.deletedAt)))
      .orderBy(desc(bankSms.receivedAt), desc(bankSms.id))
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

function smsExists(tx: Tx, id: string): boolean {
  return tx.select({ id: bankSms.id }).from(bankSms).where(eq(bankSms.id, id)).get() !== undefined;
}

function insertRow(tx: Tx, sms: BankSms, now: string): void {
  tx.insert(bankSms).values({ ...sms, createdAt: now, updatedAt: now }).run();
}

function patchEntry(tx: Tx, entryId: string, patch: AttachPatch, now: string): void {
  const found = tx.select({ id: entries.id }).from(entries).where(and(eq(entries.id, entryId), isNull(entries.deletedAt))).get();
  if (!found) throw new Error(`Entry ${entryId} not found`);
  if (patch.upiRef != null) assertRefFree(tx, patch.upiRef, entryId);
  tx.update(entries).set({ ...patch, updatedAt: now }).where(eq(entries.id, entryId)).run();
}

/** Matches the `entries_upi_ref` unique index, which also covers soft-deleted rows. */
function assertRefFree(tx: Tx, upiRef: string, entryId: string): void {
  const taken = tx
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.upiRef, upiRef), ne(entries.id, entryId)))
    .get();
  if (taken) throw new DuplicateUpiRefError(upiRef);
}
