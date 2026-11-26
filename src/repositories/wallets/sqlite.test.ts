/**
 * @jest-environment node
 */
import { sql } from 'drizzle-orm';

import { wallets } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';

import { createTestDb } from '../test-db';

import { describeWalletsContract, wallet } from './contract';
import { SqliteWalletsRepository } from './sqlite';

const T1 = '2026-12-01T04:30:00.000Z';
const T2 = '2026-12-02T04:30:00.000Z';

describeWalletsContract('SqliteWalletsRepository', async () => new SqliteWalletsRepository(createTestDb()));

function rowOf(db: Db, id: string) {
  return db.select().from(wallets).where(sql`${wallets.id} = ${id}`).get();
}

// SPEC.md section 3: wallets table checks, timestamps and soft delete.
describe('SqliteWalletsRepository: SQLite only', () => {
  it.each<{ case: string; over: Record<string, unknown> }>([
    { case: 'unknown colour key is rejected', over: { colorKey: 'black' } },
    { case: 'unknown category tag is rejected', over: { categoryTag: 'rent' } },
    { case: 'negative monthly amount is rejected', over: { monthlyAmount: -1 } },
    { case: 'unknown unused money mode is rejected', over: { unusedMoney: 'keep' } },
    { case: 'unknown period is rejected', over: { period: 'weekly' } },
  ])('$case', async ({ over }) => {
    const repo = new SqliteWalletsRepository(createTestDb());
    await expect(repo.insert({ ...wallet('food'), ...over } as never, T1)).rejects.toThrow();
  });

  it.each<{ case: string; over: Record<string, unknown> }>([
    { case: 'monthly amount of zero is allowed', over: { monthlyAmount: 0 } },
    { case: 'null category tag is allowed', over: { categoryTag: null } },
    { case: 'carry mode is allowed', over: { unusedMoney: 'carry' } },
  ])('$case', async ({ over }) => {
    const repo = new SqliteWalletsRepository(createTestDb());
    await expect(repo.insert({ ...wallet('food'), ...over } as never, T1)).resolves.toBeUndefined();
  });

  it('insert sets created_at and updated_at, update bumps only updated_at', async () => {
    const db = createTestDb();
    const repo = new SqliteWalletsRepository(db);
    await repo.insert(wallet('food'), T1);
    expect(rowOf(db, 'food')).toMatchObject({ createdAt: T1, updatedAt: T1, deletedAt: null });
    await repo.update('food', { name: 'Eats' }, T2);
    expect(rowOf(db, 'food')).toMatchObject({ name: 'Eats', createdAt: T1, updatedAt: T2 });
    await repo.setOrder(['food'], T1);
    expect(rowOf(db, 'food')).toMatchObject({ updatedAt: T1 });
  });

  it('a soft-deleted wallet is hidden from list and get, and update throws', async () => {
    const db = createTestDb();
    const repo = new SqliteWalletsRepository(db);
    await repo.insertMany([wallet('food'), wallet('fun')], T1);
    db.update(wallets).set({ deletedAt: T2 }).where(sql`${wallets.id} = 'food'`).run();
    expect((await repo.list({ includeArchived: true })).map((w) => w.id)).toEqual(['fun']);
    expect(await repo.get('food')).toBeNull();
    await expect(repo.update('food', { name: 'x' }, T2)).rejects.toThrow();
    await expect(repo.setOrder(['food'], T2)).rejects.toThrow();
  });

  it('is_system round-trips as a boolean', async () => {
    const repo = new SqliteWalletsRepository(createTestDb());
    await repo.insert(wallet('other', { isSystem: true, monthlyAmount: 0 }), T1);
    expect((await repo.get('other'))?.isSystem).toBe(true);
  });
});
