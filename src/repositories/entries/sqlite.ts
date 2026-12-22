import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';

import { entries } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import type { Entry, EntryDirection, EntryKind, EntryQuery, EntrySource, EntryStatus, EntryTotal, Page, Verification } from '@/types/ledger';

import { EntryStatusChangedError, type EntriesRepository, type EntryFieldsPatch, type EntryPatch, type TotalsFilter } from './index';
import { insertEntryRow, liveStatus, patchEntryRow } from './sqlite-tx';

type Row = typeof entries.$inferSelect;

function toEntry(row: Row): Entry {
  return {
    id: row.id,
    walletId: row.walletId,
    kind: row.kind as EntryKind,
    status: row.status as EntryStatus,
    amount: row.amount,
    periodKey: row.periodKey,
    occurredAt: row.occurredAt,
    resolvedAt: row.resolvedAt,
    source: row.source as EntrySource,
    verification: row.verification as Verification | null,
    merchantUpiId: row.merchantUpiId,
    merchantName: row.merchantName,
    merchantMcc: row.merchantMcc,
    upiRef: row.upiRef,
    smsId: row.smsId,
    note: row.note,
    overspend: row.overspend,
    ...(row.subscriptionId !== null && row.subscriptionChargeOn !== null ? { subscription: { id: row.subscriptionId, chargeOn: row.subscriptionChargeOn } } : null),
  };
}

const live = isNull(entries.deletedAt);
const CURSOR_SEPARATOR = '|';

/** SPEC.md section 3: `in` is credit and positive adjust; `out` is debit, expire and negative adjust. */
function directionWhere(direction: EntryDirection | undefined): SQL | undefined {
  if (direction === 'in') return or(eq(entries.kind, 'credit'), and(eq(entries.kind, 'adjust'), gt(entries.amount, 0)));
  if (direction === 'out') return or(inArray(entries.kind, ['debit', 'expire']), and(eq(entries.kind, 'adjust'), lt(entries.amount, 0)));
  return undefined;
}

function rangeWhere(filter: { walletId?: string; from?: string; to?: string }): (SQL | undefined)[] {
  return [
    filter.walletId ? eq(entries.walletId, filter.walletId) : undefined,
    filter.from ? gte(entries.occurredAt, filter.from) : undefined,
    filter.to ? lte(entries.occurredAt, filter.to) : undefined,
  ];
}

/** Rows older than the cursor in (occurred_at desc, id desc) order. */
function cursorWhere(cursor: string | null | undefined): SQL | undefined {
  if (!cursor) return undefined;
  const at = cursor.indexOf(CURSOR_SEPARATOR);
  if (at < 0) throw new Error(`Not a page cursor: "${cursor}"`);
  const occurredAt = cursor.slice(0, at);
  const id = cursor.slice(at + 1);
  return or(lt(entries.occurredAt, occurredAt), and(eq(entries.occurredAt, occurredAt), lt(entries.id, id)));
}

const cursorOf = (e: Entry) => `${e.occurredAt}${CURSOR_SEPARATOR}${e.id}`;

/**
 * Ledger entries in SQLite through Drizzle (SPEC.md section 3). Soft-deleted rows are hidden from
 * reads but keep their `upi_ref` and cycle slot, because the unique indexes still see them.
 */
export class SqliteEntriesRepository implements EntriesRepository {
  constructor(private readonly db: Db) {}

  async get(id: string): Promise<Entry | null> {
    const row = this.db.select().from(entries).where(and(eq(entries.id, id), live)).get();
    return row ? toEntry(row) : null;
  }

  async list(query: EntryQuery): Promise<Page<Entry>> {
    if (!Number.isInteger(query.limit) || query.limit < 1) throw new Error(`Page limit must be 1 or more, got ${query.limit}`);
    const rows = this.db
      .select()
      .from(entries)
      .where(and(live, ...rangeWhere(query), directionWhere(query.direction), cursorWhere(query.cursor)))
      .orderBy(desc(entries.occurredAt), desc(entries.id))
      .limit(query.limit + 1)
      .all();
    const items = rows.slice(0, query.limit).map(toEntry);
    const nextCursor = rows.length > query.limit ? cursorOf(items[items.length - 1]) : null;
    return { items, nextCursor };
  }

  async listPending(): Promise<Entry[]> {
    const rows = this.db
      .select()
      .from(entries)
      .where(and(live, eq(entries.status, 'pending')))
      .orderBy(asc(entries.occurredAt), asc(entries.id))
      .all();
    return rows.map(toEntry);
  }

  async totals(filter: TotalsFilter = {}): Promise<EntryTotal[]> {
    const rows = this.db
      .select({
        walletId: entries.walletId,
        kind: entries.kind,
        status: entries.status,
        periodKey: entries.periodKey,
        amount: sql<number>`coalesce(sum(${entries.amount}), 0)`.mapWith(Number),
        count: count(),
      })
      .from(entries)
      .where(and(live, ...rangeWhere(filter), directionWhere(filter.direction)))
      .groupBy(entries.walletId, entries.kind, entries.status, entries.periodKey)
      .all();
    return rows.map((r) => ({ ...r, kind: r.kind as EntryKind, status: r.status as EntryStatus }));
  }

  async listCharges(subscriptionId?: string): Promise<Entry[]> {
    const rows = this.db
      .select()
      .from(entries)
      // `> ''` is every linked entry. With `is not null`, or a plain `occurred_at` order, SQLite walks the
      // whole ledger. This reads only the linked rows, through `entries_subscription`.
      .where(and(live, subscriptionId === undefined ? gt(entries.subscriptionId, '') : eq(entries.subscriptionId, subscriptionId)))
      .orderBy(sql`+${entries.occurredAt} desc`, desc(entries.id))
      .all();
    return rows.map(toEntry);
  }

  async insert(entry: Entry, now: string): Promise<void> {
    this.db.transaction((tx) => insertEntryRow(tx, entry, now));
  }

  async insertCycle(list: Entry[], now: string): Promise<number> {
    const wrong = list.find((e) => e.kind !== 'credit' && e.kind !== 'expire');
    if (wrong) throw new Error(`Cycle rows must be credit or expire, got ${wrong.kind} for ${wrong.id}`);
    return this.db.transaction((tx) => {
      let inserted = 0;
      for (const entry of list) {
        // The slot check counts soft-deleted rows, as the partial unique index does.
        const slot = tx
          .select({ id: entries.id })
          .from(entries)
          .where(and(eq(entries.walletId, entry.walletId), eq(entries.kind, entry.kind), eq(entries.periodKey, entry.periodKey)))
          .get();
        if (slot) continue;
        insertEntryRow(tx, entry, now);
        inserted += 1;
      }
      return inserted;
    });
  }

  async update(id: string, patch: EntryFieldsPatch, now: string): Promise<void> {
    this.db.transaction((tx) => patchEntryRow(tx, id, patch, now));
  }

  async updateIf(id: string, expected: EntryStatus, patch: EntryPatch, now: string): Promise<boolean> {
    return this.db.transaction((tx) => {
      try {
        patchEntryRow(tx, id, patch, now, expected);
        return true;
      } catch (error) {
        if (error instanceof EntryStatusChangedError) return false;
        throw error;
      }
    });
  }

  async softDelete(id: string, now: string): Promise<void> {
    this.db.transaction((tx) => {
      liveStatus(tx, id);
      tx.update(entries).set({ deletedAt: now, updatedAt: now }).where(eq(entries.id, id)).run();
    });
  }
}
