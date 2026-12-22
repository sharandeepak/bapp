/**
 * @jest-environment node
 */
import type { Database } from 'better-sqlite3';
import { eq } from 'drizzle-orm';

import { entries } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import { SqliteWalletsRepository } from '@/repositories/wallets/sqlite';

import { createTestDb } from '../test-db';

import { describeEntriesContract, entry, WALLETS } from './contract';
import { DuplicateUpiRefError } from './index';
import { SqliteEntriesRepository } from './sqlite';

const T1 = '2026-12-01T04:30:00.000Z';
const T2 = '2026-12-02T04:30:00.000Z';

async function setup() {
  const db = createTestDb();
  await new SqliteWalletsRepository(db).insertMany(WALLETS, T1);
  return { db, repo: new SqliteEntriesRepository(db) };
}

describeEntriesContract('SqliteEntriesRepository', async () => (await setup()).repo);

const rowOf = (db: Db, id: string) => db.select().from(entries).where(eq(entries.id, id)).get();

// SPEC.md section 3: entries table checks, foreign key, partial unique indexes and soft delete.
describe('SqliteEntriesRepository: SQLite only', () => {
  it.each<{ case: string; over: Record<string, unknown> }>([
    { case: 'unknown kind is rejected', over: { kind: 'transfer' } },
    { case: 'unknown status is rejected', over: { status: 'failed' } },
    { case: 'unknown source is rejected', over: { source: 'bank' } },
    { case: 'unknown verification is rejected', over: { verification: 'maybe' } },
    { case: 'negative debit is rejected', over: { amount: -1 } },
    { case: 'negative credit is rejected', over: { kind: 'credit', source: 'cycle', amount: -1 } },
    { case: 'unknown wallet breaks the foreign key', over: { walletId: 'nope' } },
  ])('$case', async ({ over }) => {
    const { repo } = await setup();
    await expect(repo.insert({ ...entry('e1'), ...over } as never, T1)).rejects.toThrow();
  });

  it.each<{ case: string; over: Record<string, unknown> }>([
    { case: 'negative adjust is allowed', over: { kind: 'adjust', amount: -500 } },
    { case: 'zero debit is allowed by the table', over: { amount: 0 } },
    { case: 'null verification is allowed', over: { verification: null } },
  ])('$case', async ({ over }) => {
    const { repo } = await setup();
    await expect(repo.insert({ ...entry('e1'), ...over } as never, T1)).resolves.toBeUndefined();
  });

  it.each<{ case: string; first: Record<string, unknown>; second: Record<string, unknown>; allowed: boolean }>([
    { case: 'second credit in another period is allowed', first: { kind: 'credit' }, second: { kind: 'credit', periodKey: '2027-01' }, allowed: true },
    { case: 'credit and expire share a period', first: { kind: 'credit' }, second: { kind: 'expire' }, allowed: true },
    { case: 'credit for another wallet in the same period is allowed', first: { kind: 'credit' }, second: { kind: 'credit', walletId: 'fun' }, allowed: true },
    { case: 'two debits in one period are allowed', first: {}, second: {}, allowed: true },
    { case: 'two adjusts in one period are allowed', first: { kind: 'adjust' }, second: { kind: 'adjust' }, allowed: true },
    { case: 'two null UPI references are allowed', first: { upiRef: null }, second: { upiRef: null }, allowed: true },
    { case: 'second expire in the same wallet and period is rejected', first: { kind: 'expire' }, second: { kind: 'expire' }, allowed: false },
  ])('$case', async ({ first, second, allowed }) => {
    const { repo } = await setup();
    await repo.insert(entry('a', { source: 'cycle', ...first } as never), T1);
    const attempt = repo.insert(entry('b', { source: 'cycle', ...second } as never), T1);
    if (allowed) await expect(attempt).resolves.toBeUndefined();
    else await expect(attempt).rejects.toThrow();
  });

  it('a soft-deleted entry still blocks its UPI reference with DuplicateUpiRefError', async () => {
    const { repo } = await setup();
    await repo.insert(entry('a', { upiRef: '612345678901' }), T1);
    await repo.softDelete('a', T2);
    await expect(repo.insert(entry('b', { upiRef: '612345678901' }), T2)).rejects.toThrow(DuplicateUpiRefError);
  });

  it('insertCycle skips a slot held by a soft-deleted credit', async () => {
    const { repo } = await setup();
    await repo.insert(entry('c1', { kind: 'credit', source: 'cycle' }), T1);
    await repo.softDelete('c1', T2);
    await expect(repo.insertCycle([entry('c2', { kind: 'credit', source: 'cycle' })], T2)).resolves.toBe(0);
  });

  it('timestamps: insert sets both, update bumps updated_at, soft delete sets deleted_at', async () => {
    const { db, repo } = await setup();
    await repo.insert(entry('a'), T1);
    expect(rowOf(db, 'a')).toMatchObject({ createdAt: T1, updatedAt: T1, deletedAt: null });
    await repo.update('a', { note: 'tea' }, T2);
    expect(rowOf(db, 'a')).toMatchObject({ createdAt: T1, updatedAt: T2, note: 'tea' });
    await repo.softDelete('a', T1);
    expect(rowOf(db, 'a')).toMatchObject({ deletedAt: T1, updatedAt: T1 });
  });

  it('a soft-deleted entry cannot be deleted or updated again', async () => {
    const { repo } = await setup();
    await repo.insert(entry('a'), T1);
    await repo.softDelete('a', T2);
    await expect(repo.softDelete('a', T2)).rejects.toThrow();
    await expect(repo.update('a', { note: 'x' }, T2)).rejects.toThrow();
  });

  it('overspend round-trips as a boolean', async () => {
    const { repo } = await setup();
    await repo.insert(entry('a', { overspend: true }), T1);
    expect((await repo.get('a'))?.overspend).toBe(true);
  });

  it('a malformed cursor throws', async () => {
    const { repo } = await setup();
    await expect(repo.list({ direction: 'all', limit: 5, cursor: 'garbage' })).rejects.toThrow();
  });
});

// `listCharges` runs after every new entry, so it must not scan a ledger that grows for years.
describe('SqliteEntriesRepository.listCharges', () => {
  it.each<{ case: string; id?: string }>([{ case: 'one subscription', id: 'sub1' }, { case: 'every subscription' }])('$case uses the index', async ({ id }) => {
    const { db, repo } = await setup();
    const client = (db as unknown as { $client: Database }).$client;
    const prepare = jest.spyOn(client, 'prepare');
    await repo.listCharges(id);
    const [query] = prepare.mock.calls[0];
    const plan = client.prepare(`explain query plan ${query}`).all(...(id ? [id] : [''])) as { detail: string }[];
    expect(plan.map((p) => p.detail).join('\n')).toContain('entries_subscription');
  });
});
