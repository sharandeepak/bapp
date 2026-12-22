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

import { withoutForeignKeys } from './foreign-keys';
import { paymentSignals, entries, wallets } from './schema';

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
    { case: 'bills tag is allowed', insert: (db) => db.insert(wallets).values(walletRow({ id: 'w', categoryTag: 'bills' })).run(), throws: false },
    { case: 'health tag is allowed', insert: (db) => db.insert(wallets).values(walletRow({ id: 'w', categoryTag: 'health' })).run(), throws: false },
    { case: 'null category tag is allowed', insert: (db) => db.insert(wallets).values(walletRow({ id: 'w', categoryTag: null })).run(), throws: false },
    { case: 'entry for a missing wallet fails', insert: (db) => db.insert(entries).values(entryRow('x', { walletId: 'nope' })).run(), throws: true },
    { case: 'unknown SMS status fails', insert: (db) => db.insert(paymentSignals).values({ id: 's', receivedAt: NOW, sender: 'AX-HDFCBK', amount: 100, status: 'new', ...stamps }).run(), throws: true },
    // .scratch/payment-signals/spec.md: notification signals and entries.
    { case: 'notification entry source and verification are allowed', insert: (db) => db.insert(entries).values(entryRow('x', { source: 'notification', verification: 'notification' })).run(), throws: false },
    { case: 'SMS signal defaults to source sms', insert: (db) => db.insert(paymentSignals).values({ id: 's', receivedAt: NOW, sender: 'AX-HDFCBK', amount: 100, status: 'unassigned', ...stamps }).run(), throws: false },
    { case: 'notification signal with a UPI app is allowed', insert: (db) => db.insert(paymentSignals).values({ id: 'n-1', receivedAt: NOW, sender: 'GPay', amount: 100, status: 'unassigned', source: 'notification', app: 'gpay', ...stamps }).run(), throws: false },
    { case: 'bank email signal is allowed', insert: (db) => db.insert(paymentSignals).values({ id: 'e-mb1-m1', receivedAt: NOW, sender: 'HDFC Bank', amount: 100, status: 'unassigned', source: 'email', bankId: 'hdfc', accountLast4: '4321', mailboxId: 'mb1', messageId: 'm1', ...stamps }).run(), throws: false },
    { case: 'unknown signal source fails', insert: (db) => db.insert(paymentSignals).values({ id: 's', receivedAt: NOW, sender: 'x', amount: 100, status: 'unassigned', source: 'fax', ...stamps }).run(), throws: true },
    { case: 'unknown UPI app fails', insert: (db) => db.insert(paymentSignals).values({ id: 's', receivedAt: NOW, sender: 'x', amount: 100, status: 'unassigned', source: 'notification', app: 'amazonpay', ...stamps }).run(), throws: true },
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
const DRIZZLE_DIR = join(__dirname, '../../../drizzle');

/** A database with only the migrations whose tag sorts before `before`, as on a phone with an older app. */
function migratedUpTo(before: string) {
  const dir = mkdtempSync(join(tmpdir(), 'bapp-migrations-'));
  cpSync(DRIZZLE_DIR, dir, { recursive: true });
  const journalPath = join(dir, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] };
  writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.tag < before) }));
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: dir });
  return { sqlite, db };
}

/** The rest of the migrations, with foreign keys off as `withoutForeignKeys` runs them in the app. */
function upgrade(sqlite: ReturnType<typeof migratedUpTo>['sqlite'], db: ReturnType<typeof migratedUpTo>['db']) {
  sqlite.pragma('foreign_keys = OFF');
  migrate(db, { migrationsFolder: DRIZZLE_DIR });
  sqlite.pragma('foreign_keys = ON');
}

describe('payment signal migrations on existing data', () => {
  it('keeps entries and bank SMS rows and marks old signals as SMS', () => {
    const { sqlite, db } = migratedUpTo('0002');
    sqlite.exec(`
      insert into wallets (id, name, icon, color_key, monthly_amount, unused_money, sort_order, created_at, updated_at) values ('food', 'Food', '*', 'lavender', 100, 'expire', 0, '${NOW}', '${NOW}');
      insert into entries (id, wallet_id, kind, status, amount, period_key, occurred_at, source, verification, upi_ref, sms_id, created_at, updated_at) values ('e1', 'food', 'debit', 'confirmed', 100, '2026-12', '${NOW}', 'qr', 'sms', '612345678901', 's1', '${NOW}', '${NOW}');
      insert into bank_sms (id, received_at, sender, amount, status, entry_id, upi_ref, created_at, updated_at) values ('s1', '${NOW}', 'AX-HDFCBK', 100, 'matched', 'e1', '612345678901', '${NOW}', '${NOW}');
    `);
    upgrade(sqlite, db);

    expect(sqlite.prepare('select id, upi_ref from entries').all()).toEqual([{ id: 'e1', upi_ref: '612345678901' }]);
    expect(sqlite.prepare('select id, entry_id, source, app, paired_id from payment_signals').all()).toEqual([{ id: 's1', entry_id: 'e1', source: 'sms', app: null, paired_id: null }]);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  });
});

// Ticket 03: `bank_sms` becomes `payment_signals`. A phone with signals from the older app keeps
// every row and every column, and the old table is gone.
describe('payment_signals rename on existing data', () => {
  const OLD = [
    { id: 's1', received_at: NOW, sender: 'AX-HDFCBK', amount: 100, payee_upi_id: 'tea@okaxis', payee_name: 'Sharma Tea', upi_ref: '612345678901', status: 'matched', entry_id: 'e1', source: 'sms', app: null, paired_id: 'n-gpay-1', created_at: NOW, updated_at: NOW, deleted_at: null },
    { id: 'n-gpay-1', received_at: NOW, sender: 'GPay', amount: 100, payee_upi_id: null, payee_name: 'Sharma Tea', upi_ref: null, status: 'matched', entry_id: 'e1', source: 'notification', app: 'gpay', paired_id: 's1', created_at: NOW, updated_at: NOW, deleted_at: null },
    { id: 's2', received_at: '2026-12-02T04:30:00.000Z', sender: 'VM-SBIINB', amount: 2500, payee_upi_id: 'x@ybl', payee_name: null, upi_ref: '699999999999', status: 'ignored', entry_id: null, source: 'sms', app: null, paired_id: null, created_at: NOW, updated_at: NOW, deleted_at: NOW },
  ];

  function oldPhone() {
    const { sqlite, db } = migratedUpTo('0005');
    sqlite.exec(`
      insert into wallets (id, name, icon, color_key, monthly_amount, unused_money, sort_order, created_at, updated_at) values ('food', 'Food', '*', 'lavender', 100, 'expire', 0, '${NOW}', '${NOW}');
      insert into entries (id, wallet_id, kind, status, amount, period_key, occurred_at, source, verification, upi_ref, sms_id, created_at, updated_at) values ('e1', 'food', 'debit', 'confirmed', 100, '2026-12', '${NOW}', 'qr', 'sms', '612345678901', 's1', '${NOW}', '${NOW}');
    `);
    const insert = sqlite.prepare(`insert into bank_sms (${Object.keys(OLD[0]).join(', ')}) values (${Object.keys(OLD[0]).map((k) => '@' + k).join(', ')})`);
    for (const row of OLD) insert.run(row);
    upgrade(sqlite, db);
    return sqlite;
  }

  it('keeps every row and column under the new name', () => {
    const sqlite = oldPhone();
    expect(sqlite.prepare(`select ${Object.keys(OLD[0]).join(', ')} from payment_signals order by id`).all()).toEqual([...OLD].sort((a, b) => (a.id < b.id ? -1 : 1)));
    expect(sqlite.prepare('select id from entries').all()).toEqual([{ id: 'e1' }]);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  });

  it('drops the old table name', () => {
    const sqlite = oldPhone();
    expect(sqlite.prepare("select name from sqlite_master where name like '%bank_sms%'").all()).toEqual([]);
  });

  it.each<{ case: string; row: Record<string, unknown> }>([
    { case: 'unknown status still fails', row: { status: 'new' } },
    { case: 'zero amount still fails', row: { amount: 0 } },
    { case: 'unknown source still fails', row: { source: 'fax' } },
  ])('$case after the rename', ({ row }) => {
    const sqlite = oldPhone();
    const values = { ...OLD[2], id: 'x', ...row };
    expect(() => sqlite.prepare(`insert into payment_signals (${Object.keys(values).join(', ')}) values (${Object.keys(values).map((k) => '@' + k).join(', ')})`).run(values)).toThrow(/CHECK/);
  });
});

// .scratch/bank-email/spec.md, data: the bank email migration adds signal source `email`, entry
// source and verification `email`, and four nullable signal columns. Old rows keep every value.
describe('bank email migration on existing data', () => {
  const OLD_SIGNAL = { id: 's1', received_at: NOW, sender: 'AX-HDFCBK', amount: 100, payee_upi_id: 'tea@okaxis', payee_name: 'Sharma Tea', upi_ref: '612345678901', status: 'matched', entry_id: 'e1', source: 'sms', app: null, paired_id: null, created_at: NOW, updated_at: NOW, deleted_at: null };
  const OLD_ENTRY = { id: 'e1', wallet_id: 'food', kind: 'debit', status: 'confirmed', amount: 100, period_key: '2026-12', occurred_at: NOW, source: 'qr', verification: 'sms', upi_ref: '612345678901', sms_id: 's1' };

  function oldPhone() {
    const { sqlite, db } = migratedUpTo('0006');
    sqlite.exec(`insert into wallets (id, name, icon, color_key, monthly_amount, unused_money, sort_order, created_at, updated_at) values ('food', 'Food', '*', 'lavender', 100, 'expire', 0, '${NOW}', '${NOW}');`);
    const insert = (table: string, row: Record<string, unknown>) =>
      sqlite.prepare(`insert into ${table} (${Object.keys(row).join(', ')}) values (${Object.keys(row).map((k) => '@' + k).join(', ')})`).run(row);
    insert('entries', { ...OLD_ENTRY, created_at: NOW, updated_at: NOW });
    insert('payment_signals', OLD_SIGNAL);
    upgrade(sqlite, db);
    return { sqlite, insert };
  }

  it('keeps old signal and entry rows, with the new columns empty', () => {
    const { sqlite } = oldPhone();
    expect(sqlite.prepare('select * from payment_signals').all()).toEqual([{ ...OLD_SIGNAL, bank_id: null, account_last4: null, mailbox_id: null, message_id: null }]);
    expect(sqlite.prepare(`select ${Object.keys(OLD_ENTRY).join(', ')} from entries`).all()).toEqual([OLD_ENTRY]);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  });

  it.each<{ case: string; table: 'payment_signals' | 'entries'; row: Record<string, unknown>; throws: boolean }>([
    { case: 'an email signal with its bank, account, mailbox and message', table: 'payment_signals', row: { id: 'e-mb1-m1', source: 'email', bank_id: 'hdfc', account_last4: '4321', mailbox_id: 'mb1', message_id: 'm1', upi_ref: '634812345678' }, throws: false },
    { case: 'an unknown signal source still fails', table: 'payment_signals', row: { id: 'x', source: 'fax' }, throws: true },
    { case: 'an entry from a bank email, verified by it', table: 'entries', row: { id: 'e2', source: 'email', verification: 'email', upi_ref: null, sms_id: 'e-mb1-m1' }, throws: false },
    { case: 'an unknown entry source still fails', table: 'entries', row: { id: 'e2', source: 'fax', upi_ref: null }, throws: true },
    { case: 'an unknown verification still fails', table: 'entries', row: { id: 'e2', verification: 'fax', upi_ref: null }, throws: true },
  ])('$case', ({ table, row, throws }) => {
    const { insert } = oldPhone();
    const base = table === 'entries' ? { ...OLD_ENTRY, created_at: NOW, updated_at: NOW } : OLD_SIGNAL;
    const run = () => insert(table, { ...base, ...row });
    if (throws) expect(run).toThrow(/CHECK/);
    else expect(run).not.toThrow();
  });
});

// .scratch/bank-email/spec.md, data: the tracked accounts migration adds `tracked_accounts` and the
// signal status `held` (a debit from an account you have not answered for). Old rows keep every value.
describe('tracked accounts migration on existing data', () => {
  const OLD_SIGNAL = { id: 'e-mb1-m1', received_at: NOW, sender: 'HDFC Bank', amount: 100, payee_upi_id: null, payee_name: 'Sharma Tea', upi_ref: '634812345678', status: 'unassigned', entry_id: null, source: 'email', app: null, paired_id: null, bank_id: 'hdfc', account_last4: '4321', mailbox_id: 'mb1', message_id: 'm1', created_at: NOW, updated_at: NOW, deleted_at: null };
  const OLD_ENTRY = { id: 'e1', wallet_id: 'food', kind: 'debit', status: 'confirmed', amount: 100, period_key: '2026-12', occurred_at: NOW, source: 'email', verification: 'email', upi_ref: null, sms_id: 's2' };

  function oldPhone() {
    const { sqlite, db } = migratedUpTo('0008');
    sqlite.exec(`insert into wallets (id, name, icon, color_key, monthly_amount, unused_money, sort_order, created_at, updated_at) values ('food', 'Food', '*', 'lavender', 100, 'expire', 0, '${NOW}', '${NOW}');`);
    const insert = (table: string, row: Record<string, unknown>) =>
      sqlite.prepare(`insert into ${table} (${Object.keys(row).join(', ')}) values (${Object.keys(row).map((k) => '@' + k).join(', ')})`).run(row);
    insert('entries', { ...OLD_ENTRY, created_at: NOW, updated_at: NOW });
    insert('payment_signals', OLD_SIGNAL);
    upgrade(sqlite, db);
    return { sqlite, insert };
  }

  it('keeps old signal and entry rows, and starts with no tracked accounts', () => {
    const { sqlite } = oldPhone();
    expect(sqlite.prepare('select * from payment_signals').all()).toEqual([OLD_SIGNAL]);
    expect(sqlite.prepare(`select ${Object.keys(OLD_ENTRY).join(', ')} from entries`).all()).toEqual([OLD_ENTRY]);
    expect(sqlite.prepare('select * from tracked_accounts').all()).toEqual([]);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  });

  it.each<{ case: string; table: 'payment_signals' | 'tracked_accounts'; row: Record<string, unknown>; throws: boolean }>([
    { case: 'a held signal', table: 'payment_signals', row: { ...OLD_SIGNAL, id: 'e-mb1-m2', status: 'held' }, throws: false },
    { case: 'an unknown signal status still fails', table: 'payment_signals', row: { ...OLD_SIGNAL, id: 'e-mb1-m2', status: 'waiting' }, throws: true },
    { case: 'a tracked account', table: 'tracked_accounts', row: { bank_id: 'hdfc', account_last4: '4321', state: 'tracked', first_seen_at: NOW, created_at: NOW, updated_at: NOW }, throws: false },
    { case: 'an unknown account state fails', table: 'tracked_accounts', row: { bank_id: 'hdfc', account_last4: '4321', state: 'maybe', first_seen_at: NOW, created_at: NOW, updated_at: NOW }, throws: true },
  ])('$case', ({ table, row, throws }) => {
    const { insert } = oldPhone();
    const run = () => insert(table, row);
    if (throws) expect(run).toThrow(/CHECK/);
    else expect(run).not.toThrow();
  });
});

// Architecture review, Database: lookups by UPI reference (same signal read twice) use an index,
// not a scan of a table that grows with every signal.
describe('payment_signals indexes', () => {
  it.each<{ case: string; where: ReturnType<typeof sql>; index: string }>([
    { case: 'by UPI reference', where: sql`upi_ref in ('612345678901', '699999999999')`, index: 'payment_signals_upi_ref' },
    { case: 'by status, newest first', where: sql`status = 'unassigned'`, index: 'payment_signals_status_received' },
    { case: 'by time window', where: sql`received_at between ${NOW} and ${NOW}`, index: 'payment_signals_received' },
  ])('$case', ({ where, index }) => {
    const plan = seeded().all<{ detail: string }>(sql`explain query plan select id from payment_signals where ${where} and deleted_at is null`);
    expect(plan.map((p) => p.detail).join('\n')).toContain(index);
  });
});

// Bills and Health: SQLite changes a CHECK only by rebuilding `wallets`, which `entries` point at.
describe('wallet category migration on existing data', () => {
  function oldPhone() {
    const old = migratedUpTo('0010');
    old.sqlite.exec(`
      insert into wallets (id, name, icon, color_key, category_tag, monthly_amount, unused_money, sort_order, created_at, updated_at) values
        ('food', 'Food', '*', 'lavender', 'food', 100, 'expire', 0, '${NOW}', '${NOW}'),
        ('trip', 'Travel', '*', 'sky', 'travel', 200, 'carry', 1, '${NOW}', '${NOW}');
      insert into entries (id, wallet_id, kind, status, amount, period_key, occurred_at, source, created_at, updated_at) values
        ('e1', 'food', 'debit', 'confirmed', 100, '2026-12', '${NOW}', 'manual', '${NOW}', '${NOW}'),
        ('e2', 'trip', 'credit', 'confirmed', 200, '2026-12', '${NOW}', 'cycle', '${NOW}', '${NOW}');
    `);
    return old;
  }

  it('the migration alone fails on a phone with entries', () => {
    const { db } = oldPhone();
    expect(() => migrate(db, { migrationsFolder: DRIZZLE_DIR })).toThrow();
  });

  it('withoutForeignKeys keeps every wallet and entry, and turns the keys on again', async () => {
    const { sqlite, db } = oldPhone();
    const before = { wallets: sqlite.prepare('select * from wallets order by id').all(), entries: sqlite.prepare('select * from entries order by id').all() };
    await withoutForeignKeys((sql) => sqlite.exec(sql), () => migrate(db, { migrationsFolder: DRIZZLE_DIR }));

    expect({ wallets: sqlite.prepare('select * from wallets order by id').all(), entries: sqlite.prepare('select * from entries order by id').all() }).toEqual({
      ...before,
      // Subscriptions add two columns. An entry from before them is linked to none.
      entries: before.entries.map((e) => ({ ...(e as object), subscription_id: null, subscription_charge_on: null })),
    });
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(() => sqlite.exec("update wallets set category_tag = 'bills' where id = 'food'")).not.toThrow();
    expect(() => sqlite.exec("update entries set wallet_id = 'nowhere' where id = 'e1'")).toThrow(/FOREIGN KEY/);
  });

  it('a migration that fails part way rolls back, keeps the data and turns the keys on again', async () => {
    const { sqlite, db } = oldPhone();
    sqlite.exec('create table __new_wallets (id text)');
    await expect(withoutForeignKeys((sql) => sqlite.exec(sql), () => migrate(db, { migrationsFolder: DRIZZLE_DIR }))).rejects.toThrow(/__new_wallets/);
    expect(sqlite.inTransaction).toBe(false);
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(sqlite.prepare('select id from wallets order by id').all()).toEqual([{ id: 'food' }, { id: 'trip' }]);
    sqlite.exec('drop table __new_wallets');
    await withoutForeignKeys((sql) => sqlite.exec(sql), () => migrate(db, { migrationsFolder: DRIZZLE_DIR }));
    expect(() => sqlite.exec("update wallets set category_tag = 'health' where id = 'food'")).not.toThrow();
  });

  it('a failed migration still turns the keys on again', async () => {
    const { sqlite } = oldPhone();
    await expect(withoutForeignKeys((sql) => sqlite.exec(sql), () => Promise.reject(new Error('broken')))).rejects.toThrow('broken');
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
  });
});

// SPEC.md section 3: `0011_subscriptions` adds two columns and `0012_subscription_entries` rebuilds `entries` for a CHECK.
describe('subscription migrations on existing data', () => {
  const OLD_ENTRY = {
    id: 'e1', wallet_id: 'food', kind: 'debit', status: 'confirmed', amount: 14900, period_key: '2026-12', occurred_at: '2026-12-01T01:00:00.000Z',
    resolved_at: '2026-12-01T02:00:00.000Z', source: 'sms', verification: 'manual', merchant_upi_id: 'tea@ybl', merchant_name: 'Sharma Tea', merchant_mcc: '5411',
    upi_ref: '612345678901', sms_id: 's1', note: 'chai', overspend: 1, created_at: '2026-12-01T03:00:00.000Z', updated_at: '2026-12-01T04:00:00.000Z', deleted_at: '2026-12-01T05:00:00.000Z',
  };

  function upgraded() {
    const { sqlite, db } = migratedUpTo('0011');
    sqlite.exec(`insert into wallets (id, name, icon, color_key, monthly_amount, unused_money, sort_order, created_at, updated_at) values ('food', 'Food', '*', 'lavender', 100, 'expire', 0, '${NOW}', '${NOW}');`);
    const insert = (row: Record<string, unknown>) =>
      sqlite.prepare(`insert into entries (${Object.keys(row).join(', ')}) values (${Object.keys(row).map((k) => '@' + k).join(', ')})`).run(row);
    insert(OLD_ENTRY);
    const indexes = () => sqlite.prepare("select name, sql from sqlite_master where type = 'index' and tbl_name = 'entries' and sql is not null order by name").all() as { name: string }[];
    const before = indexes();
    upgrade(sqlite, db);
    return { sqlite, insert, before, indexes };
  }

  it('every column keeps its own value, a deleted row included', () => {
    const { sqlite } = upgraded();
    expect(sqlite.prepare('select * from entries').all()).toEqual([{ ...OLD_ENTRY, subscription_id: null, subscription_charge_on: null }]);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  });

  it('entries keeps every index it had', () => {
    const { before, indexes } = upgraded();
    expect(indexes()).toEqual(expect.arrayContaining(before));
    expect(indexes().map((i) => i.name)).toEqual(['entries_cycle_once', 'entries_expected_once', 'entries_occurred', 'entries_status_created', 'entries_subscription', 'entries_upi_ref', 'entries_wallet_occurred']);
  });

  it.each<{ case: string; row: Record<string, unknown>; throws: RegExp | null }>([
    { case: 'an expected charge', row: { source: 'subscription' }, throws: null },
    { case: 'an unknown source still fails', row: { source: 'fax' }, throws: /CHECK/ },
    { case: 'the UPI reference of the deleted row is still taken', row: { upi_ref: OLD_ENTRY.upi_ref }, throws: /UNIQUE/ },
    { case: 'a missing wallet still fails', row: { wallet_id: 'nope' }, throws: /FOREIGN KEY/ },
  ])('$case', ({ row, throws }) => {
    const { insert } = upgraded();
    const run = () => insert({ ...OLD_ENTRY, id: 'e2', upi_ref: null, ...row });
    if (throws) expect(run).toThrow(throws);
    else expect(run).not.toThrow();
  });
});
