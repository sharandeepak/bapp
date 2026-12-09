/**
 * @jest-environment node
 */
import { and, eq, isNull } from 'drizzle-orm';

import { entries, wallets } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import { WALLETS } from '@/repositories/entries/contract';
import { DuplicateUpiRefError, type EntriesRepository, type EntryPatch } from '@/repositories/entries';
import type { Entry, EntryKind, EntrySource, EntryStatus, Verification } from '@/types/ledger';

import { createTestDb } from '../test-db';

import { describeBankSmsContract } from './contract';
import { SqliteBankSmsRepository } from './sqlite';

const NOW = '2026-12-20T04:30:00.000Z';

/**
 * The contract reads and writes entries in the same database. The SQLite entries repository is PR3;
 * until it lands, this test-only stand-in covers the three methods the contract calls.
 */
function entriesOver(db: Db): EntriesRepository {
  const toEntry = (row: typeof entries.$inferSelect): Entry => {
    const { createdAt: _c, updatedAt: _u, deletedAt: _d, ...rest } = row;
    return {
      ...rest,
      kind: rest.kind as EntryKind,
      status: rest.status as EntryStatus,
      source: rest.source as EntrySource,
      verification: rest.verification as Verification | null,
    };
  };
  const taken = (upiRef: string | null | undefined, id: string) => {
    if (upiRef == null) return;
    const other = db.select().from(entries).where(eq(entries.upiRef, upiRef)).get();
    if (other && other.id !== id) throw new DuplicateUpiRefError(upiRef);
  };
  const unused = async () => {
    throw new Error('not used by the bank SMS contract');
  };
  return {
    async get(id) {
      const row = db.select().from(entries).where(and(eq(entries.id, id), isNull(entries.deletedAt))).get();
      return row ? toEntry(row) : null;
    },
    async insert(entry: Entry, now: string) {
      taken(entry.upiRef, entry.id);
      db.insert(entries).values({ ...entry, createdAt: now, updatedAt: now }).run();
    },
    async update(id: string, patch: EntryPatch, now: string) {
      taken(patch.upiRef, id);
      db.update(entries).set({ ...patch, updatedAt: now }).where(eq(entries.id, id)).run();
    },
    list: unused,
    listPending: unused,
    totals: unused,
    insertCycle: unused,
    softDelete: unused,
  };
}

describeBankSmsContract('SqliteBankSmsRepository', async () => {
  const db = createTestDb();
  for (const w of WALLETS) db.insert(wallets).values({ ...w, createdAt: NOW, updatedAt: NOW }).run();
  return { sms: new SqliteBankSmsRepository(db), entries: entriesOver(db) };
});

// SPEC.md section 3: the table's own constraints still hold under the repository.
describe('SqliteBankSmsRepository: table rules', () => {
  it.each<{ case: string; amount: number; status: string }>([
    { case: 'zero amount is rejected by CHECK', amount: 0, status: 'unassigned' },
    { case: 'unknown status is rejected by CHECK', amount: 100, status: 'lost' },
  ])('$case', async ({ amount, status }) => {
    const repo = new SqliteBankSmsRepository(createTestDb());
    await expect(
      repo.insert({ id: 's1', receivedAt: NOW, sender: 'AX-HDFCBK', amount, payeeUpiId: null, payeeName: null, upiRef: null, status: status as 'unassigned', entryId: null, source: 'sms', app: null, pairedId: null }, NOW),
    ).rejects.toThrow();
  });
});
