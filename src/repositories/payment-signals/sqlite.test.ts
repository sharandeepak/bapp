/**
 * @jest-environment node
 */
import { wallets } from '@/repositories/db/schema';
import { WALLETS } from '@/repositories/entries/contract';
import { SqliteEntriesRepository } from '@/repositories/entries/sqlite';
import { NO_ORIGIN } from '@/types/payments';

import { createTestDb } from '../test-db';

import { describePaymentSignalsContract } from './contract';
import { SqlitePaymentSignalsRepository } from './sqlite';

const NOW = '2026-12-20T04:30:00.000Z';

// The contract reads and writes entries through the real SQLite entries repository, in the same database.
describePaymentSignalsContract('SqlitePaymentSignalsRepository', async () => {
  const db = createTestDb();
  for (const w of WALLETS) db.insert(wallets).values({ ...w, createdAt: NOW, updatedAt: NOW }).run();
  return { sms: new SqlitePaymentSignalsRepository(db), entries: new SqliteEntriesRepository(db) };
});

// SPEC.md section 3: the table's own constraints still hold under the repository.
describe('SqlitePaymentSignalsRepository: table rules', () => {
  it.each<{ case: string; amount: number; status: string }>([
    { case: 'zero amount is rejected by CHECK', amount: 0, status: 'unassigned' },
    { case: 'unknown status is rejected by CHECK', amount: 100, status: 'lost' },
  ])('$case', async ({ amount, status }) => {
    const repo = new SqlitePaymentSignalsRepository(createTestDb());
    await expect(
      repo.insert({ id: 's1', receivedAt: NOW, sender: 'AX-HDFCBK', amount, payeeUpiId: null, payeeName: null, upiRef: null, status: status as 'unassigned', entryId: null, source: 'sms', app: null, pairedId: null, ...NO_ORIGIN }, NOW),
    ).rejects.toThrow();
  });
});
