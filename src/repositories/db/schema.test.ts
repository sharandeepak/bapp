/**
 * @jest-environment node
 */
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
    // .scratch/payment-signals/spec.md: notification signals and entries.
    { case: 'notification entry source and verification are allowed', insert: (db) => db.insert(entries).values(entryRow('x', { source: 'notification', verification: 'notification' })).run(), throws: false },
    { case: 'SMS signal defaults to source sms', insert: (db) => db.insert(bankSms).values({ id: 's', receivedAt: NOW, sender: 'AX-HDFCBK', amount: 100, status: 'unassigned', ...stamps }).run(), throws: false },
    { case: 'notification signal with a UPI app is allowed', insert: (db) => db.insert(bankSms).values({ id: 'n-1', receivedAt: NOW, sender: 'GPay', amount: 100, status: 'unassigned', source: 'notification', app: 'gpay', ...stamps }).run(), throws: false },
    { case: 'unknown signal source fails', insert: (db) => db.insert(bankSms).values({ id: 's', receivedAt: NOW, sender: 'x', amount: 100, status: 'unassigned', source: 'email', ...stamps }).run(), throws: true },
    { case: 'unknown UPI app fails', insert: (db) => db.insert(bankSms).values({ id: 's', receivedAt: NOW, sender: 'x', amount: 100, status: 'unassigned', source: 'notification', app: 'amazonpay', ...stamps }).run(), throws: true },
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

// .scratch/payment-signals/spec.md: the signal migrations rebuild `entries` and `bank_sms` on a phone
// that already has matched SMS. Every row must survive, with SMS as the source.
describe('payment signal migrations on existing data', () => {
  it('keeps entries and bank SMS rows and marks old signals as SMS', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bapp-migrations-'));
    const drizzleDir = join(__dirname, '../../../drizzle');
    cpSync(drizzleDir, dir, { recursive: true });
    const journalPath = join(dir, 'meta/_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] };
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.tag < '0002') }));

    const sqlite = new Database(':memory:');
    sqlite.pragma('foreign_keys = ON');
    const db = drizzle(sqlite);
    migrate(db, { migrationsFolder: dir });
    sqlite.exec(`
      insert into wallets (id, name, icon, color_key, monthly_amount, unused_money, sort_order, created_at, updated_at) values ('food', 'Food', '*', 'lavender', 100, 'expire', 0, '${NOW}', '${NOW}');
      insert into entries (id, wallet_id, kind, status, amount, period_key, occurred_at, source, verification, upi_ref, sms_id, created_at, updated_at) values ('e1', 'food', 'debit', 'confirmed', 100, '2026-12', '${NOW}', 'qr', 'sms', '612345678901', 's1', '${NOW}', '${NOW}');
      insert into bank_sms (id, received_at, sender, amount, status, entry_id, upi_ref, created_at, updated_at) values ('s1', '${NOW}', 'AX-HDFCBK', 100, 'matched', 'e1', '612345678901', '${NOW}', '${NOW}');
    `);
    migrate(db, { migrationsFolder: drizzleDir });

    expect(sqlite.prepare('select id, upi_ref from entries').all()).toEqual([{ id: 'e1', upi_ref: '612345678901' }]);
    expect(sqlite.prepare('select id, entry_id, source, app, paired_id from bank_sms').all()).toEqual([{ id: 's1', entry_id: 'e1', source: 'sms', app: null, paired_id: null }]);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  });
});
