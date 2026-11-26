/**
 * @jest-environment node
 */
import { sql } from 'drizzle-orm';

import { createTestDb } from '../test-db';

import { bankSms, entries, wallets } from './schema';

const NOW = '2026-12-01T04:30:00.000Z';
const stamps = { createdAt: NOW, updatedAt: NOW };

type EntryRow = typeof entries.$inferInsert;
type WalletRow = typeof wallets.$inferInsert;

const walletRow = (over: Partial<WalletRow> = {}): WalletRow => ({
  id: 'food', name: 'Food', icon: '🍜', colorKey: 'lavender', monthlyAmount: 100000, unusedMoney: 'expire', sortOrder: 0, ...stamps, ...over,
});

const entryRow = (id: string, over: Partial<EntryRow> = {}): EntryRow => ({
  id, walletId: 'food', kind: 'debit', status: 'confirmed', amount: 1000, periodKey: '2026-12',
  occurredAt: NOW, source: 'manual', ...stamps, ...over,
});

function seeded() {
  const db = createTestDb();
  db.insert(wallets).values(walletRow()).run();
  return db;
}

// SPEC.md section 3: entries unique indexes (cycle idempotency, one SMS one entry).
describe('entries unique indexes', () => {
  it.each<{ case: string; first: EntryRow; second: EntryRow; throws: boolean }>([
    { case: 'second credit for the same wallet and period fails', first: entryRow('c1', { kind: 'credit' }), second: entryRow('c2', { kind: 'credit' }), throws: true },
    { case: 'second expire for the same wallet and period fails', first: entryRow('e1', { kind: 'expire' }), second: entryRow('e2', { kind: 'expire' }), throws: true },
    { case: 'credit in the next period is allowed', first: entryRow('c1', { kind: 'credit' }), second: entryRow('c2', { kind: 'credit', periodKey: '2027-01' }), throws: false },
    { case: 'credit and expire in one period are allowed', first: entryRow('c1', { kind: 'credit' }), second: entryRow('e1', { kind: 'expire' }), throws: false },
    { case: 'two debits in one period are allowed', first: entryRow('d1'), second: entryRow('d2'), throws: false },
    { case: 'same UPI reference twice fails', first: entryRow('d1', { upiRef: '612345678901' }), second: entryRow('d2', { upiRef: '612345678901' }), throws: true },
    { case: 'two entries without a UPI reference are allowed', first: entryRow('d1'), second: entryRow('d2'), throws: false },
    { case: 'a soft-deleted credit still holds its slot', first: entryRow('c1', { kind: 'credit', deletedAt: NOW }), second: entryRow('c2', { kind: 'credit' }), throws: true },
  ])('$case', ({ first, second, throws }) => {
    const db = seeded();
    db.insert(entries).values(first).run();
    const attempt = () => db.insert(entries).values(second).run();
    if (throws) expect(attempt).toThrow(/UNIQUE/);
    else expect(attempt).not.toThrow();
  });
});

// SPEC.md section 3: text enums and amounts with CHECK.
describe('checks', () => {
  it.each<{ case: string; insert: (db: ReturnType<typeof seeded>) => unknown; throws: boolean }>([
    { case: 'unknown entry kind fails', insert: (db) => db.insert(entries).values(entryRow('x', { kind: 'refund' })).run(), throws: true },
    { case: 'unknown status fails', insert: (db) => db.insert(entries).values(entryRow('x', { status: 'failed' })).run(), throws: true },
    { case: 'unknown verification fails', insert: (db) => db.insert(entries).values(entryRow('x', { verification: 'bank' })).run(), throws: true },
    { case: 'negative debit fails', insert: (db) => db.insert(entries).values(entryRow('x', { amount: -1 })).run(), throws: true },
    { case: 'negative adjust is allowed', insert: (db) => db.insert(entries).values(entryRow('x', { kind: 'adjust', amount: -1 })).run(), throws: false },
    { case: 'zero credit for Other is allowed', insert: (db) => db.insert(entries).values(entryRow('x', { kind: 'credit', amount: 0 })).run(), throws: false },
    { case: 'negative monthly amount fails', insert: (db) => db.insert(wallets).values(walletRow({ id: 'w', monthlyAmount: -1 })).run(), throws: true },
    { case: 'unknown category tag fails', insert: (db) => db.insert(wallets).values(walletRow({ id: 'w', categoryTag: 'fuel' })).run(), throws: true },
    { case: 'null category tag is allowed', insert: (db) => db.insert(wallets).values(walletRow({ id: 'w', categoryTag: null })).run(), throws: false },
    { case: 'entry for a missing wallet fails', insert: (db) => db.insert(entries).values(entryRow('x', { walletId: 'nope' })).run(), throws: true },
    { case: 'unknown SMS status fails', insert: (db) => db.insert(bankSms).values({ id: 's', receivedAt: NOW, sender: 'AX-HDFCBK', amount: 100, status: 'new', ...stamps }).run(), throws: true },
  ])('$case', ({ insert, throws }) => {
    const db = seeded();
    if (throws) expect(() => insert(db)).toThrow();
    else expect(() => insert(db)).not.toThrow();
  });
});

// Speed rule: the wallet entries page reads an index in order, with no sort step.
describe('entries list query plan', () => {
  it.each<{ case: string; where: ReturnType<typeof sql>; index: string }>([
    { case: 'one wallet', where: sql`wallet_id = 'food'`, index: 'entries_wallet_occurred' },
    { case: 'every wallet', where: sql`1 = 1`, index: 'entries_occurred' },
  ])('$case', ({ where, index }) => {
    const db = seeded();
    const plan = db.all<{ detail: string }>(
      sql`explain query plan select id from entries where ${where} and deleted_at is null and (occurred_at < ${NOW} or (occurred_at = ${NOW} and id < 'z')) order by occurred_at desc, id desc limit 51`,
    );
    const details = plan.map((p) => p.detail).join('\n');
    expect(details).toContain(index);
    expect(details).not.toContain('TEMP B-TREE');
  });
});
