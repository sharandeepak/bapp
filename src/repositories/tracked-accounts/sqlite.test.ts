/**
 * @jest-environment node
 */
import { trackedAccounts } from '@/repositories/db/schema';

import { createTestDb } from '../test-db';

import { describeTrackedAccountsContract } from './contract';
import { SqliteTrackedAccountsRepository } from './sqlite';

const T1 = '2026-12-01T04:30:00.000Z';

describeTrackedAccountsContract('SqliteTrackedAccountsRepository', async () => new SqliteTrackedAccountsRepository(createTestDb()));

// SPEC.md section 3, tracked_accounts: one row per bank and last four, a state CHECK, timestamps.
describe('tracked_accounts table', () => {
  const row = (over: Partial<typeof trackedAccounts.$inferInsert> = {}) => ({ bankId: 'hdfc', accountLast4: '1234', state: 'tracked', firstSeenAt: T1, createdAt: T1, updatedAt: T1, ...over });

  it.each<{ case: string; rows: (typeof trackedAccounts.$inferInsert)[]; throws: RegExp | null }>([
    { case: 'one account', rows: [row()], throws: null },
    { case: 'same bank and digits twice fails', rows: [row(), row({ state: 'ignored' })], throws: /UNIQUE/ },
    { case: 'same digits at another bank is fine', rows: [row(), row({ bankId: 'sbi' })], throws: null },
    { case: 'an unknown state fails', rows: [row({ state: 'maybe' })], throws: /CHECK/ },
  ])('$case', ({ rows, throws }) => {
    const db = createTestDb();
    const run = () => {
      for (const r of rows) db.insert(trackedAccounts).values(r).run();
    };
    if (throws) expect(run).toThrow(throws);
    else expect(run).not.toThrow();
  });

  it('a soft-deleted account is not listed, and seeing it again brings it back undecided', async () => {
    const db = createTestDb();
    db.insert(trackedAccounts).values(row({ deletedAt: T1 })).run();
    const repo = new SqliteTrackedAccountsRepository(db);
    expect(await repo.list()).toEqual([]);
    await repo.noteSeen([{ bankId: 'hdfc', last4: '1234' }], '2026-12-02T04:30:00.000Z');
    expect(await repo.list()).toEqual([{ bankId: 'hdfc', last4: '1234', state: 'undecided', firstSeenAt: '2026-12-02T04:30:00.000Z' }]);
  });

  it('a soft-deleted account set again comes back with the new state, first seen now', async () => {
    const db = createTestDb();
    db.insert(trackedAccounts).values(row({ state: 'ignored', deletedAt: T1 })).run();
    const repo = new SqliteTrackedAccountsRepository(db);
    await repo.setStates([{ bankId: 'hdfc', last4: '1234', state: 'tracked' }], '2026-12-02T04:30:00.000Z');
    expect(await repo.list()).toEqual([{ bankId: 'hdfc', last4: '1234', state: 'tracked', firstSeenAt: '2026-12-02T04:30:00.000Z' }]);
  });
});
