/**
 * @jest-environment node
 */
import { eq } from 'drizzle-orm';

import { merchantMemory, merchantNames, wallets } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import type { MerchantMemory } from '@/types/payments';

import { createTestDb } from '../test-db';

import { describeMerchantsContract } from './contract';
import { SqliteMerchantsRepository } from './sqlite';

const T1 = '2026-12-01T04:30:00.000Z';
const T2 = '2026-12-02T04:30:00.000Z';

function dbWithWallets(): Db {
  const db = createTestDb();
  for (const id of ['food', 'fun']) {
    db.insert(wallets)
      .values({ id, name: id, icon: '*', colorKey: 'lavender', monthlyAmount: 0, unusedMoney: 'expire', sortOrder: 0, createdAt: T1, updatedAt: T1 })
      .run();
  }
  return db;
}

describeMerchantsContract('SqliteMerchantsRepository', async () => new SqliteMerchantsRepository(dbWithWallets()));

// SPEC.md section 3: merchant_memory table (UPI ID key, wallet foreign key, timestamps, soft delete)
describe('SqliteMerchantsRepository rows', () => {
  const TEA: MerchantMemory = { upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' };

  it.each<{ case: string; writes: [MerchantMemory, string][]; deleteFirst: boolean; read: MerchantMemory | null; row: object | null }>([
    { case: 'first write sets created and updated', writes: [[TEA, T1]], deleteFirst: false, read: TEA, row: { createdAt: T1, updatedAt: T1, deletedAt: null } },
    {
      case: 'second write keeps created and bumps updated',
      writes: [[TEA, T1], [{ ...TEA, walletId: 'fun' }, T2]],
      deleteFirst: false,
      read: { ...TEA, walletId: 'fun' },
      row: { createdAt: T1, updatedAt: T2, deletedAt: null },
    },
    { case: 'soft-deleted row reads as null', writes: [[TEA, T1]], deleteFirst: true, read: null, row: { createdAt: T1, updatedAt: T1, deletedAt: T1 } },
  ])('$case', async ({ writes, deleteFirst, read, row }) => {
    const db = dbWithWallets();
    const repo = new SqliteMerchantsRepository(db);
    for (const [m, at] of writes) await repo.upsert(m, at);
    if (deleteFirst) db.update(merchantMemory).set({ deletedAt: T1 }).where(eq(merchantMemory.upiId, 'tea@okaxis')).run();

    expect(await repo.get('tea@okaxis')).toEqual(read);
    const rows = db.select({ createdAt: merchantMemory.createdAt, updatedAt: merchantMemory.updatedAt, deletedAt: merchantMemory.deletedAt }).from(merchantMemory).all();
    expect(rows).toEqual(row ? [row] : []);
  });

  it('a new pick revives a soft-deleted row', async () => {
    const db = dbWithWallets();
    const repo = new SqliteMerchantsRepository(db);
    await repo.upsert(TEA, T1);
    db.update(merchantMemory).set({ deletedAt: T1 }).run();
    await repo.upsert({ ...TEA, walletId: 'fun' }, T2);
    expect(await repo.get('TEA@okaxis')).toEqual({ ...TEA, walletId: 'fun' });
  });

  it('a wallet that does not exist is refused by the foreign key', async () => {
    const repo = new SqliteMerchantsRepository(dbWithWallets());
    await expect(repo.upsert({ ...TEA, walletId: 'missing' }, T1)).rejects.toThrow(/FOREIGN KEY/);
    expect(await repo.get('tea@okaxis')).toBeNull();
  });
});

// .scratch/payment-signals/spec.md: merchant_names table (name key, wallet foreign key, soft delete).
describe('SqliteMerchantsRepository name rows', () => {
  const TEA = { nameKey: 'sharma tea stall', walletId: 'food', lastName: 'Sharma Tea Stall' };

  it.each<{ case: string; run: (db: Db, repo: SqliteMerchantsRepository) => Promise<unknown>; expected: object | null }>([
    {
      case: 'soft-deleted name reads as null',
      run: async (db, repo) => {
        await repo.upsertName(TEA, T1);
        db.update(merchantNames).set({ deletedAt: T1 }).run();
      },
      expected: null,
    },
    {
      case: 'a new pick revives a soft-deleted name',
      run: async (db, repo) => {
        await repo.upsertName(TEA, T1);
        db.update(merchantNames).set({ deletedAt: T1 }).run();
        await repo.upsertName({ ...TEA, walletId: 'fun' }, T2);
      },
      expected: { ...TEA, walletId: 'fun' },
    },
  ])('$case', async ({ run, expected }) => {
    const db = dbWithWallets();
    const repo = new SqliteMerchantsRepository(db);
    await run(db, repo);
    expect(await repo.getByName(TEA.nameKey)).toEqual(expected);
  });

  // The card's copy (SPEC.md section 5) must not place a payment by a name that was deleted.
  it.each<{ case: string; deleted: string[]; expected: string[] }>([
    { case: 'listNames keeps live names', deleted: [], expected: ['bhola chai', 'sharma tea stall'] },
    { case: 'listNames skips a soft-deleted name', deleted: ['sharma tea stall'], expected: ['bhola chai'] },
    { case: 'listNames is empty when every name is soft-deleted', deleted: ['bhola chai', 'sharma tea stall'], expected: [] },
  ])('$case', async ({ deleted, expected }) => {
    const db = dbWithWallets();
    const repo = new SqliteMerchantsRepository(db);
    await repo.upsertName(TEA, T1);
    await repo.upsertName({ nameKey: 'bhola chai', walletId: 'fun', lastName: 'Bhola Chai' }, T1);
    for (const key of deleted) db.update(merchantNames).set({ deletedAt: T2 }).where(eq(merchantNames.nameKey, key)).run();
    expect((await repo.listNames()).map((m) => m.nameKey)).toEqual(expected);
  });

  it('a wallet that does not exist is refused by the foreign key', async () => {
    const repo = new SqliteMerchantsRepository(dbWithWallets());
    await expect(repo.upsertName({ ...TEA, walletId: 'missing' }, T1)).rejects.toThrow(/FOREIGN KEY/);
  });
});
