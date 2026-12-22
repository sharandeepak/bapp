import type { Entry, EntryQuery, EntryStatus, EntryTotal, Page } from '@/types/ledger';

import { DuplicateExpectedChargeError, DuplicateUpiRefError, EntryNotFoundError, type EntriesRepository, type EntryFieldsPatch, type EntryPatch, type TotalsFilter } from './index';

const isIn = (e: Entry) => e.kind === 'credit' || (e.kind === 'adjust' && e.amount > 0);
const isOut = (e: Entry) => e.kind === 'debit' || e.kind === 'expire' || (e.kind === 'adjust' && e.amount < 0);
const isCycleKind = (e: Entry) => e.kind === 'credit' || e.kind === 'expire';
const sameCycleSlot = (a: Entry, b: Entry) =>
  isCycleKind(a) && a.kind === b.kind && a.walletId === b.walletId && a.periodKey === b.periodKey;
const sameExpected = (a: Entry, b: Entry) =>
  a.source === 'subscription' && b.source === 'subscription' && !!a.subscription && a.subscription.id === b.subscription?.id && a.subscription.chargeOn === b.subscription?.chargeOn;
/** Without an empty link, as SQLite returns an entry that has none. */
function clean({ subscription, ...entry }: Entry): Entry {
  return subscription ? { ...entry, subscription: { ...subscription } } : entry;
}
const cursorOf = (e: Entry) => `${e.occurredAt}|${e.id}`;
/** Newest first by occurredAt, then id. */
const newestFirst = (a: Entry, b: Entry) => (cursorOf(a) < cursorOf(b) ? 1 : cursorOf(a) > cursorOf(b) ? -1 : 0);

/**
 * In-memory entries for unit tests. Same rules as SQLite:
 * soft-deleted rows are hidden from reads but still hold their `upiRef` and cycle slot.
 */
export class MemoryEntriesRepository implements EntriesRepository {
  private readonly rows = new Map<string, Entry>();
  private readonly deleted = new Set<string>();

  private live(): Entry[] {
    return [...this.rows.values()].filter((e) => !this.deleted.has(e.id));
  }

  /** The partial unique indexes from SPEC.md section 3, checked against every row. */
  private assertUnique(next: Entry, others: Iterable<Entry> = this.rows.values()) {
    for (const e of others) {
      if (e.id === next.id) continue;
      if (next.upiRef !== null && e.upiRef === next.upiRef) throw new DuplicateUpiRefError(next.upiRef);
      if (sameExpected(next, e)) throw new DuplicateExpectedChargeError(next.subscription!.id, next.subscription!.chargeOn);
      if (sameCycleSlot(next, e)) throw new Error(`Wallet ${next.walletId} already has a ${next.kind} for ${next.periodKey}`);
    }
  }

  async get(id: string): Promise<Entry | null> {
    const row = this.rows.get(id);
    return row && !this.deleted.has(id) ? { ...row } : null;
  }

  async list(query: EntryQuery): Promise<Page<Entry>> {
    if (!Number.isInteger(query.limit) || query.limit < 1) throw new Error(`Page limit must be 1 or more, got ${query.limit}`);
    const matches = this.live()
      .filter((e) => !query.walletId || e.walletId === query.walletId)
      .filter((e) => query.direction === 'all' || (query.direction === 'in' ? isIn(e) : isOut(e)))
      .filter((e) => !query.from || e.occurredAt >= query.from)
      .filter((e) => !query.to || e.occurredAt <= query.to)
      .filter((e) => !query.cursor || cursorOf(e) < query.cursor)
      .sort(newestFirst);
    const items = matches.slice(0, query.limit).map((e) => ({ ...e }));
    const nextCursor = matches.length > query.limit ? cursorOf(items[items.length - 1]) : null;
    return { items, nextCursor };
  }

  async listPending(): Promise<Entry[]> {
    return this.live()
      .filter((e) => e.status === 'pending')
      .sort((a, b) => newestFirst(b, a))
      .map((e) => ({ ...e }));
  }

  async listCharges(subscriptionId?: string): Promise<Entry[]> {
    return this.live()
      .filter((e) => e.subscription && (subscriptionId === undefined || e.subscription.id === subscriptionId))
      .sort(newestFirst)
      .map((e) => ({ ...e }));
  }

  async totals(filter?: TotalsFilter): Promise<EntryTotal[]> {
    const groups = new Map<string, EntryTotal>();
    for (const e of this.live()) {
      if (filter?.walletId && e.walletId !== filter.walletId) continue;
      if (filter?.from && e.occurredAt < filter.from) continue;
      if (filter?.to && e.occurredAt > filter.to) continue;
      if (filter?.direction === 'in' && !isIn(e)) continue;
      if (filter?.direction === 'out' && !isOut(e)) continue;
      const key = [e.walletId, e.kind, e.status, e.periodKey].join('|');
      const group = groups.get(key) ?? { walletId: e.walletId, kind: e.kind, status: e.status, periodKey: e.periodKey, amount: 0, count: 0 };
      group.amount += e.amount;
      group.count += 1;
      groups.set(key, group);
    }
    return [...groups.values()];
  }

  async insert(entry: Entry, _now: string): Promise<void> {
    if (this.rows.has(entry.id)) throw new Error(`Entry ${entry.id} already exists`);
    this.assertUnique(entry);
    this.rows.set(entry.id, clean(entry));
  }

  async insertCycle(entries: Entry[], _now: string): Promise<number> {
    const wrong = entries.find((e) => !isCycleKind(e));
    if (wrong) throw new Error(`Cycle rows must be credit or expire, got ${wrong.kind} for ${wrong.id}`);
    const fresh: Entry[] = [];
    for (const entry of entries) {
      if (![...this.rows.values(), ...fresh].some((e) => sameCycleSlot(entry, e))) fresh.push(entry);
    }
    // Check every row before writing any, so a failure writes nothing (one transaction in SQLite).
    for (const entry of fresh) {
      if (this.rows.has(entry.id)) throw new Error(`Entry ${entry.id} already exists`);
      this.assertUnique(entry, [...this.rows.values(), ...fresh]);
    }
    for (const entry of fresh) this.rows.set(entry.id, { ...entry });
    return fresh.length;
  }

  async update(id: string, patch: EntryFieldsPatch, _now: string): Promise<void> {
    this.patch(id, patch);
  }

  async updateIf(id: string, expected: EntryStatus, patch: EntryPatch, _now: string): Promise<boolean> {
    if (this.mustGet(id).status !== expected) return false;
    this.patch(id, patch);
    return true;
  }

  private mustGet(id: string): Entry {
    const row = this.rows.get(id);
    if (!row || this.deleted.has(id)) throw new EntryNotFoundError(id);
    return row;
  }

  private patch(id: string, patch: EntryPatch): void {
    // An undefined field is left alone, as Drizzle does.
    const set = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    const next: Entry = { ...this.mustGet(id), ...set };
    this.assertUnique(next);
    this.rows.set(id, clean(next));
  }

  async softDelete(id: string, _now: string): Promise<void> {
    this.mustGet(id);
    this.deleted.add(id);
  }
}
