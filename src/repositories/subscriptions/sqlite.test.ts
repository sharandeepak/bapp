/**
 * @jest-environment node
 */
import { WALLETS } from '@/repositories/entries/contract';
import { SqliteEntriesRepository } from '@/repositories/entries/sqlite';
import { SqliteWalletsRepository } from '@/repositories/wallets/sqlite';

import { createTestDb } from '../test-db';

import { describeSubscriptionsContract, subscription } from './contract';
import { SqliteSubscriptionsRepository } from './sqlite';

const NOW = '2026-12-01T04:30:00.000Z';

async function setup() {
  const db = createTestDb();
  await new SqliteWalletsRepository(db).insertMany(WALLETS, NOW);
  return { repo: new SqliteSubscriptionsRepository(db), entries: new SqliteEntriesRepository(db) };
}

describeSubscriptionsContract('SqliteSubscriptionsRepository', setup);

describe('SqliteSubscriptionsRepository: SQLite only', () => {
  it.each<{ case: string; over: Record<string, unknown> }>([
    { case: 'unknown state', over: { state: 'paused' } },
    { case: 'unknown cycle', over: { cycle: 'daily' } },
    { case: 'unknown pay method', over: { payMethod: 'cash' } },
    { case: 'unknown UPI app', over: { upiApp: 'bank' } },
    { case: 'negative price', over: { price: -1 } },
    { case: 'charge day 0', over: { chargeDay: 0 } },
    { case: 'charge day 32', over: { chargeDay: 32 } },
    { case: 'unknown wallet', over: { walletId: 'nope' } },
  ])('$case is rejected', async ({ over }) => {
    const { repo } = await setup();
    await expect(repo.insert({ ...subscription('a'), ...over }, NOW)).rejects.toThrow();
  });
});
