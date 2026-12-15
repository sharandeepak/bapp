/**
 * @jest-environment node
 */
import { sql } from 'drizzle-orm';

import { paymentSignals, entries, merchantMemory, merchantNames, settings, trackedAccounts, wallets } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';

import { createTestDb } from '../test-db';

import { SqliteMaintenanceRepository } from './sqlite';

const NOW = '2026-11-26T04:30:00.000Z';
const stamps = { createdAt: NOW, updatedAt: NOW, deletedAt: null };

const wallet = (id: string, sortOrder: number, deletedAt: string | null = null) => ({
  id,
  name: id,
  icon: '🍜',
  colorKey: 'lavender',
  categoryTag: null,
  monthlyAmount: 100000,
  unusedMoney: 'expire',
  period: 'monthly',
  isSystem: false,
  sortOrder,
  archivedAt: null,
  ...stamps,
  deletedAt,
});

const entry = (id: string, walletId: string, occurredAt: string) => ({
  id,
  walletId,
  kind: 'debit',
  status: 'confirmed',
  amount: 2000,
  periodKey: '2026-11',
  occurredAt,
  resolvedAt: null,
  source: 'manual',
  verification: 'manual',
  merchantUpiId: null,
  merchantName: null,
  merchantMcc: null,
  upiRef: null,
  smsId: null,
  note: null,
  overspend: false,
  ...stamps,
});

/** One row in every table, plus the links between them. */
function seedAll(db: Db) {
  db.insert(wallets).values([wallet('w2', 1), wallet('w1', 0), wallet('gone', 2, NOW)]).run();
  db.insert(entries).values([entry('e2', 'w1', '2026-11-20T00:00:00.000Z'), entry('e1', 'w2', '2026-11-10T00:00:00.000Z')]).run();
  db.insert(merchantMemory).values({ upiId: 'shop@upi', walletId: 'w1', lastName: 'Shop', ...stamps }).run();
  db.insert(merchantNames).values({ nameKey: 'sharma tea stall', walletId: 'w1', lastName: 'Sharma Tea Stall', ...stamps }).run();
  db.insert(paymentSignals)
    .values({ id: 's1', receivedAt: NOW, sender: 'HDFCBK', amount: 2000, payeeUpiId: null, payeeName: null, upiRef: '1234', status: 'matched', entryId: 'e1', ...stamps })
    .run();
  db.insert(trackedAccounts).values({ bankId: 'hdfc', accountLast4: '1234', state: 'tracked', firstSeenAt: NOW, ...stamps }).run();
  db.insert(settings)
    .values([
      { key: 'theme', value: '"dark"', updatedAt: NOW },
      { key: 'upiApps', value: '["gpay","bhim"]', updatedAt: NOW },
      { key: 'onboardedAt', value: 'null', updatedAt: NOW },
    ])
    .run();
}

// SPEC.md section 8, Data > Export: all tables as JSON.
describe('SqliteMaintenanceRepository.exportAll', () => {
  it.each<{ case: string; seed: boolean; expected: Record<string, unknown[]> | ((tables: Record<string, unknown[]>) => void) }>([
    { case: 'empty database lists every table empty', seed: false, expected: { wallets: [], entries: [], merchant_memory: [], merchant_names: [], payment_signals: [], tracked_accounts: [], settings: [] } },
    {
      case: 'wallets in sort order, soft-deleted kept',
      seed: true,
      expected: (t) => expect((t.wallets as { id: string }[]).map((w) => w.id)).toEqual(['w1', 'w2', 'gone']),
    },
    {
      case: 'entries oldest first with every column',
      seed: true,
      expected: (t) => {
        expect((t.entries as { id: string }[]).map((e) => e.id)).toEqual(['e1', 'e2']);
        expect(t.entries[0]).toEqual(entry('e1', 'w2', '2026-11-10T00:00:00.000Z'));
      },
    },
    {
      case: 'merchant name memory rows',
      seed: true,
      expected: (t) => expect(t.merchant_names).toEqual([{ nameKey: 'sharma tea stall', walletId: 'w1', lastName: 'Sharma Tea Stall', ...stamps }]),
    },
    { case: 'merchant memory rows', seed: true, expected: (t) => expect(t.merchant_memory).toEqual([{ upiId: 'shop@upi', walletId: 'w1', lastName: 'Shop', ...stamps }]) },
    { case: 'payment signal rows', seed: true, expected: (t) => expect(t.payment_signals).toMatchObject([{ id: 's1', upiRef: '1234', status: 'matched', entryId: 'e1' }]) },
    {
      case: 'tracked account rows by bank, then last four',
      seed: true,
      expected: (t) => expect(t.tracked_accounts).toEqual([{ bankId: 'hdfc', accountLast4: '1234', state: 'tracked', firstSeenAt: NOW, ...stamps }]),
    },
    {
      case: 'settings by key with JSON values decoded',
      seed: true,
      expected: (t) =>
        expect(t.settings).toEqual([
          { key: 'onboardedAt', value: null, updatedAt: NOW },
          { key: 'theme', value: 'dark', updatedAt: NOW },
          { key: 'upiApps', value: ['gpay', 'bhim'], updatedAt: NOW },
        ]),
    },
  ])('$case', async ({ seed, expected }) => {
    const db = createTestDb();
    if (seed) seedAll(db);
    const tables = await new SqliteMaintenanceRepository(db).exportAll();
    expect(Object.keys(tables)).toEqual(['wallets', 'entries', 'merchant_memory', 'merchant_names', 'payment_signals', 'tracked_accounts', 'settings']);
    if (typeof expected === 'function') expected(tables);
    else expect(tables).toEqual(expected);
  });

  it('the export is JSON safe', async () => {
    const db = createTestDb();
    seedAll(db);
    const tables = await new SqliteMaintenanceRepository(db).exportAll();
    expect(JSON.parse(JSON.stringify(tables))).toEqual(tables);
  });
});

// SPEC.md section 8, Data > Reset app: deletes everything.
describe('SqliteMaintenanceRepository.resetAll', () => {
  it.each<{ case: string; seed: boolean }>([
    { case: 'full database is emptied despite foreign keys', seed: true },
    { case: 'empty database stays empty', seed: false },
  ])('$case', async ({ seed }) => {
    const db = createTestDb();
    if (seed) seedAll(db);
    const repo = new SqliteMaintenanceRepository(db);

    await repo.resetAll();

    await expect(repo.exportAll()).resolves.toEqual({ wallets: [], entries: [], merchant_memory: [], merchant_names: [], payment_signals: [], tracked_accounts: [], settings: [] });
  });

  it('a delete that fails part way rolls every table back (SPEC.md section 12: never drop data silently)', async () => {
    const db = createTestDb();
    seedAll(db);
    // settings is deleted last, so the other four deletes have already run when this one aborts.
    db.run(sql`CREATE TRIGGER block_settings_delete BEFORE DELETE ON settings BEGIN SELECT RAISE(ABORT, 'database is locked'); END`);
    const repo = new SqliteMaintenanceRepository(db);
    const before = await repo.exportAll();

    await expect(repo.resetAll()).rejects.toThrow('database is locked');
    await expect(repo.exportAll()).resolves.toEqual(before);
  });

  it('the database takes new rows after a reset', async () => {
    const db = createTestDb();
    seedAll(db);
    const repo = new SqliteMaintenanceRepository(db);
    await repo.resetAll();

    db.insert(wallets).values(wallet('w1', 0)).run();
    const tables = await repo.exportAll();
    expect(tables.wallets).toHaveLength(1);
  });
});
