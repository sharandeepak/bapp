// Shared case tables for every EntriesRepository. memory.test.ts and sqlite.test.ts both run them,
// so both versions behave alike.
// SPEC.md section 3: wallet entries query, cycle idempotency, one SMS one entry.
import type { Entry, EntryQuery, Wallet } from '@/types/ledger';

import { DuplicateExpectedChargeError, DuplicateUpiRefError, EntryNotFoundError, type EntriesRepository, type EntryPatch, type TotalsFilter } from './index';

const NOW = '2026-12-20T04:30:00.000Z';

export const WALLETS: Wallet[] = ['food', 'fun'].map((id, i) => ({
  id, name: id, icon: '🍜', colorKey: 'lavender', categoryTag: null, monthlyAmount: 100000,
  unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: i, archivedAt: null,
}));

export function entry(id: string, over: Partial<Entry> = {}): Entry {
  return {
    id, walletId: 'food', kind: 'debit', status: 'confirmed', amount: 1000, periodKey: '2026-12',
    occurredAt: '2026-12-10T04:30:00.000Z', resolvedAt: null, source: 'manual', verification: 'manual',
    merchantUpiId: null, merchantName: null, merchantMcc: null, upiRef: null, smsId: null, note: null,
    overspend: false, ...over,
  };
}

const SEED: Entry[] = [
  entry('credit', { kind: 'credit', amount: 100000, source: 'cycle', verification: null, occurredAt: '2026-12-01T00:00:00.000Z' }),
  entry('d1', { occurredAt: '2026-12-05T04:30:00.000Z' }),
  entry('d2', { occurredAt: '2026-12-10T04:30:00.000Z', status: 'pending' }),
  entry('d3', { occurredAt: '2026-12-15T04:30:00.000Z', status: 'cancelled' }),
  entry('plus', { kind: 'adjust', amount: 500, occurredAt: '2026-12-16T04:30:00.000Z' }),
  entry('minus', { kind: 'adjust', amount: -300, occurredAt: '2026-12-17T04:30:00.000Z' }),
  entry('exp', { kind: 'expire', amount: 2000, source: 'cycle', verification: null, occurredAt: '2026-12-01T00:00:00.000Z', periodKey: '2026-12' }),
  entry('fun1', { walletId: 'fun', occurredAt: '2026-12-12T04:30:00.000Z' }),
];

/** `make` returns a repository whose wallets `WALLETS` already exist (SQLite needs them for the foreign key). */
export function describeEntriesContract(name: string, make: () => Promise<EntriesRepository>) {
  async function seeded() {
    const repo = await make();
    for (const e of SEED) await repo.insert(e, NOW);
    return repo;
  }

  describe(`${name}: list`, () => {
    it.each<{ case: string; query: Omit<EntryQuery, 'limit'>; expected: string[] }>([
      { case: 'all for a wallet, newest first, cancelled included', query: { walletId: 'food', direction: 'all' }, expected: ['minus', 'plus', 'd3', 'd2', 'd1', 'exp', 'credit'] },
      { case: 'money in: credit and positive adjust', query: { walletId: 'food', direction: 'in' }, expected: ['plus', 'credit'] },
      { case: 'money out: debit, expire, negative adjust', query: { walletId: 'food', direction: 'out' }, expected: ['minus', 'd3', 'd2', 'd1', 'exp'] },
      { case: 'every wallet when walletId is omitted', query: { direction: 'all', from: '2026-12-10T00:00:00.000Z', to: '2026-12-12T23:59:59.999Z' }, expected: ['fun1', 'd2'] },
      { case: 'from and to are inclusive', query: { walletId: 'food', direction: 'all', from: '2026-12-05T04:30:00.000Z', to: '2026-12-10T04:30:00.000Z' }, expected: ['d2', 'd1'] },
      { case: 'empty range', query: { walletId: 'food', direction: 'all', from: '2027-01-01T00:00:00.000Z' }, expected: [] },
    ])('$case', async ({ query, expected }) => {
      const repo = await seeded();
      const page = await repo.list({ ...query, limit: 50 });
      expect(page.items.map((e) => e.id)).toEqual(expected);
      expect(page.nextCursor).toBeNull();
    });

    it('pages with a cursor and no gaps or repeats', async () => {
      const repo = await seeded();
      const ids: string[] = [];
      let cursor: string | null = null;
      do {
        const page = await repo.list({ walletId: 'food', direction: 'all', limit: 3, cursor });
        ids.push(...page.items.map((e) => e.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(ids).toEqual(['minus', 'plus', 'd3', 'd2', 'd1', 'exp', 'credit']);
    });

    it('same occurredAt orders by id, newest id first', async () => {
      const repo = await make();
      await repo.insert(entry('a', { occurredAt: NOW }), NOW);
      await repo.insert(entry('b', { occurredAt: NOW }), NOW);
      const first = await repo.list({ direction: 'all', limit: 1 });
      const second = await repo.list({ direction: 'all', limit: 1, cursor: first.nextCursor });
      expect([...first.items, ...second.items].map((e) => e.id)).toEqual(['b', 'a']);
    });

    it.each<{ case: string; limit: number; ids: number; nextCursor: boolean }>([
      { case: 'exactly one page of rows has no next cursor', limit: 7, ids: 7, nextCursor: false },
      { case: 'one row past the page has a next cursor', limit: 6, ids: 6, nextCursor: true },
    ])('$case', async ({ limit, ids, nextCursor }) => {
      const repo = await seeded();
      const page = await repo.list({ walletId: 'food', direction: 'all', limit });
      expect(page.items).toHaveLength(ids);
      expect(page.nextCursor !== null).toBe(nextCursor);
    });

    it('a page limit below 1 throws', async () => {
      const repo = await seeded();
      await expect(repo.list({ direction: 'all', limit: 0 })).rejects.toThrow();
    });
  });

  describe(`${name}: totals`, () => {
    it.each<{ case: string; filter?: TotalsFilter; expected: { kind: string; status: string; amount: number; count: number }[] }>([
      {
        case: 'food grouped by kind and status',
        filter: { walletId: 'food' },
        expected: [
          { kind: 'adjust', status: 'confirmed', amount: 200, count: 2 },
          { kind: 'credit', status: 'confirmed', amount: 100000, count: 1 },
          { kind: 'debit', status: 'cancelled', amount: 1000, count: 1 },
          { kind: 'debit', status: 'confirmed', amount: 1000, count: 1 },
          { kind: 'debit', status: 'pending', amount: 1000, count: 1 },
          { kind: 'expire', status: 'confirmed', amount: 2000, count: 1 },
        ],
      },
      {
        case: 'money in splits a signed adjust by sign',
        filter: { walletId: 'food', direction: 'in' },
        expected: [
          { kind: 'adjust', status: 'confirmed', amount: 500, count: 1 },
          { kind: 'credit', status: 'confirmed', amount: 100000, count: 1 },
        ],
      },
      {
        case: 'money out keeps cancelled debits for the service to drop',
        filter: { walletId: 'food', direction: 'out' },
        expected: [
          { kind: 'adjust', status: 'confirmed', amount: -300, count: 1 },
          { kind: 'debit', status: 'cancelled', amount: 1000, count: 1 },
          { kind: 'debit', status: 'confirmed', amount: 1000, count: 1 },
          { kind: 'debit', status: 'pending', amount: 1000, count: 1 },
          { kind: 'expire', status: 'confirmed', amount: 2000, count: 1 },
        ],
      },
      { case: 'every wallet when walletId is omitted', filter: { from: '2026-12-12T00:00:00.000Z', to: '2026-12-12T23:59:59.999Z' }, expected: [{ kind: 'debit', status: 'confirmed', amount: 1000, count: 1 }] },
      { case: 'empty range has no groups', filter: { from: '2027-01-01T00:00:00.000Z' }, expected: [] },
      { case: 'date range narrows', filter: { walletId: 'food', from: '2026-12-05T00:00:00.000Z', to: '2026-12-06T00:00:00.000Z' }, expected: [{ kind: 'debit', status: 'confirmed', amount: 1000, count: 1 }] },
    ])('$case', async ({ filter, expected }) => {
      const repo = await seeded();
      const rows = (await repo.totals(filter)).map(({ kind, status, amount, count }) => ({ kind, status, amount, count }));
      const sort = (a: { kind: string; status: string }, b: { kind: string; status: string }) => `${a.kind}${a.status}`.localeCompare(`${b.kind}${b.status}`);
      expect(rows.sort(sort)).toEqual(expected);
    });
  });

  describe(`${name}: writes`, () => {
    it('listPending returns pending only, oldest first', async () => {
      const repo = await seeded();
      await repo.insert(entry('d0', { status: 'pending', occurredAt: '2026-12-01T05:00:00.000Z' }), NOW);
      expect((await repo.listPending()).map((e) => e.id)).toEqual(['d0', 'd2']);
    });

    it('listPending breaks a time tie by id', async () => {
      const repo = await make();
      await repo.insert(entry('p2', { status: 'pending', occurredAt: NOW }), NOW);
      await repo.insert(entry('p1', { status: 'pending', occurredAt: NOW }), NOW);
      expect((await repo.listPending()).map((e) => e.id)).toEqual(['p1', 'p2']);
    });

    it('insertCycle skips a second credit for the same wallet and period', async () => {
      const repo = await seeded();
      const inserted = await repo.insertCycle(
        [
          entry('credit-again', { kind: 'credit', source: 'cycle', amount: 100000 }),
          entry('credit-fun', { walletId: 'fun', kind: 'credit', source: 'cycle', amount: 50000 }),
          entry('credit-jan', { kind: 'credit', source: 'cycle', amount: 100000, periodKey: '2027-01' }),
        ],
        NOW,
      );
      expect(inserted).toBe(2);
      expect(await repo.get('credit-again')).toBeNull();
    });

    it('a debit in a period with a credit is not blocked by the cycle rule', async () => {
      const repo = await seeded();
      await expect(repo.insert(entry('d9'), NOW)).resolves.toBeUndefined();
    });

    it.each<{ case: string; second: 'insert' | 'update' }>([
      { case: 'insert with a used UPI reference throws', second: 'insert' },
      { case: 'update to a used UPI reference throws', second: 'update' },
    ])('$case', async ({ second }) => {
      const repo = await seeded();
      await repo.update('d1', { upiRef: '612345678901' }, NOW);
      const attempt = second === 'insert' ? repo.insert(entry('dup', { upiRef: '612345678901' }), NOW) : repo.update('d2', { upiRef: '612345678901' }, NOW);
      await expect(attempt).rejects.toThrow(DuplicateUpiRefError);
    });

    it('update keeping its own UPI reference is allowed', async () => {
      const repo = await seeded();
      await repo.update('d1', { upiRef: '612345678901' }, NOW);
      await expect(repo.update('d1', { upiRef: '612345678901', verification: 'sms' }, NOW)).resolves.toBeUndefined();
    });

    it.each<{ case: string; row: Entry }>([
      { case: 'insert of a duplicate id throws', row: entry('d1') },
      { case: 'insert of a second credit for the same wallet and period throws', row: entry('credit-again', { kind: 'credit', source: 'cycle', amount: 100000 }) },
      { case: 'insert of a second expire for the same wallet and period throws', row: entry('exp-again', { kind: 'expire', source: 'cycle', amount: 100 }) },
    ])('$case', async ({ row }) => {
      const repo = await seeded();
      await expect(repo.insert(row, NOW)).rejects.toThrow();
    });

    it.each<{ case: string; rows: Entry[] }>([
      { case: 'insertCycle with a debit row throws and writes nothing', rows: [entry('credit-jan', { kind: 'credit', source: 'cycle', periodKey: '2027-01' }), entry('d9')] },
      { case: 'insertCycle with a used id throws and writes nothing', rows: [entry('credit-jan', { kind: 'credit', source: 'cycle', periodKey: '2027-01' }), entry('d1', { kind: 'credit', source: 'cycle', walletId: 'fun', periodKey: '2027-01' })] },
    ])('$case', async ({ rows }) => {
      const repo = await seeded();
      await expect(repo.insertCycle(rows, NOW)).rejects.toThrow();
      expect(await repo.get('credit-jan')).toBeNull();
    });

    it('insertCycle with an empty list inserts nothing', async () => {
      const repo = await seeded();
      await expect(repo.insertCycle([], NOW)).resolves.toBe(0);
    });

    it.each<{ case: string; write: 'update' | 'softDelete' }>([
      { case: 'update of a missing id throws', write: 'update' },
      { case: 'softDelete of a missing id throws', write: 'softDelete' },
    ])('$case', async ({ write }) => {
      const repo = await seeded();
      const attempt = write === 'update' ? repo.update('nope', { note: 'x' }, NOW) : repo.softDelete('nope', NOW);
      await expect(attempt).rejects.toThrow();
    });

    it.each<{ case: string; row: Entry }>([
      { case: 'a soft-deleted entry keeps its UPI reference', row: entry('dup', { upiRef: '612345678901' }) },
      { case: 'a soft-deleted credit keeps its cycle slot', row: entry('credit-again', { kind: 'credit', source: 'cycle', amount: 100000 }) },
    ])('$case', async ({ row }) => {
      const repo = await seeded();
      await repo.update('d1', { upiRef: '612345678901' }, NOW);
      await repo.softDelete(row.kind === 'credit' ? 'credit' : 'd1', NOW);
      await expect(repo.insert(row, NOW)).rejects.toThrow();
    });

    it('update patches only the given fields', async () => {
      const repo = await seeded();
      await repo.update('d2', { verification: 'sms', resolvedAt: NOW }, NOW);
      expect(await repo.get('d2')).toEqual(entry('d2', { occurredAt: '2026-12-10T04:30:00.000Z', status: 'pending', verification: 'sms', resolvedAt: NOW }));
    });

    it('soft-deleted entries disappear from get, list and totals', async () => {
      const repo = await seeded();
      await repo.softDelete('d1', NOW);
      expect(await repo.get('d1')).toBeNull();
      expect((await repo.list({ walletId: 'food', direction: 'out', limit: 50 })).items.map((e) => e.id)).not.toContain('d1');
      const confirmedDebits = (await repo.totals({ walletId: 'food' })).filter((t) => t.kind === 'debit' && t.status === 'confirmed');
      expect(confirmedDebits).toEqual([]);
    });
  });

  // Architecture review bug 1: a status change applies only while the entry still has the status
  // the caller read, so a cancel made during a scan is never overwritten by auto-confirm.
  describe(`${name}: updateIf`, () => {
    const CONFIRM: EntryPatch = { status: 'confirmed', verification: 'auto', resolvedAt: NOW };
    const D2 = entry('d2', { occurredAt: '2026-12-10T04:30:00.000Z', status: 'pending' });

    it.each<{ case: string; id: string; expected: 'pending' | 'confirmed' | 'cancelled'; applied: boolean; after: Entry }>([
      { case: 'status still as expected: the patch applies', id: 'd2', expected: 'pending', applied: true, after: { ...D2, ...CONFIRM } as Entry },
      { case: 'status changed since it was read: nothing is written', id: 'd2', expected: 'cancelled', applied: false, after: D2 },
      { case: 'a confirmed entry guarded as pending is left alone', id: 'd1', expected: 'pending', applied: false, after: entry('d1', { occurredAt: '2026-12-05T04:30:00.000Z' }) },
    ])('$case', async ({ id, expected, applied, after }) => {
      const repo = await seeded();
      await expect(repo.updateIf(id, expected, CONFIRM, NOW)).resolves.toBe(applied);
      expect(await repo.get(id)).toEqual(after);
    });

    it('a cancel between the read and the write wins over auto-confirm', async () => {
      const repo = await seeded();
      await expect(repo.updateIf('d2', 'pending', { status: 'cancelled', resolvedAt: NOW }, NOW)).resolves.toBe(true);
      await expect(repo.updateIf('d2', 'pending', CONFIRM, NOW)).resolves.toBe(false);
      expect((await repo.get('d2'))?.status).toBe('cancelled');
    });

    it.each<{ case: string; id: string; patch: EntryPatch; error: unknown }>([
      { case: 'a missing id throws', id: 'nope', patch: CONFIRM, error: Error },
      { case: 'a soft-deleted id throws', id: 'gone', patch: CONFIRM, error: Error },
      { case: 'a used UPI reference throws and writes nothing', id: 'd2', patch: { ...CONFIRM, upiRef: '612345678901' }, error: DuplicateUpiRefError },
    ])('$case', async ({ id, patch, error }) => {
      const repo = await seeded();
      await repo.insert(entry('gone', { status: 'pending' }), NOW);
      await repo.softDelete('gone', NOW);
      await repo.update('d1', { upiRef: '612345678901' }, NOW);
      await expect(repo.updateIf(id, 'pending', patch, NOW)).rejects.toThrow(error as typeof Error);
      if (id === 'd2') expect(await repo.get('d2')).toEqual(D2);
    });
  });

  // SPEC.md section 3: a charge link, and one expected charge per subscription and charge date.
  describe(`${name}: subscription charges`, () => {
    const link = (chargeOn: string, id = 'sub1') => ({ subscription: { id, chargeOn } });
    const expected = (id: string, chargeOn: string, over: Partial<Entry> = {}) => entry(id, { source: 'subscription', verification: 'auto', ...link(chargeOn), ...over });

    it('listCharges: linked entries newest first, for one subscription or every one', async () => {
      const repo = await seeded();
      await repo.insert(entry('a', { occurredAt: '2026-11-16T04:30:00.000Z', ...link('2026-11-16') }), NOW);
      await repo.insert(entry('b', { occurredAt: '2026-12-16T04:30:00.000Z', ...link('2026-12-16') }), NOW);
      await repo.insert(entry('c', { occurredAt: '2026-12-01T04:30:00.000Z', ...link('2026-12-01', 'sub2') }), NOW);
      await repo.insert(entry('gone', { ...link('2026-10-16') }), NOW);
      await repo.softDelete('gone', NOW);
      expect((await repo.listCharges('sub1')).map((e) => e.id)).toEqual(['b', 'a']);
      expect((await repo.listCharges()).map((e) => e.id)).toEqual(['b', 'c', 'a']);
      expect(await repo.listCharges('nope')).toEqual([]);
      expect(await repo.get('b')).toEqual(entry('b', { occurredAt: '2026-12-16T04:30:00.000Z', ...link('2026-12-16') }));
    });

    it('a patch links an entry, leaves a link it does not name, and removes one', async () => {
      const repo = await seeded();
      await repo.update('d1', link('2026-12-05'), NOW);
      await repo.update('d1', { note: 'plan' }, NOW);
      expect(await repo.get('d1')).toMatchObject({ note: 'plan', ...link('2026-12-05') });
      await repo.update('d1', { subscription: null }, NOW);
      expect(await repo.get('d1')).toEqual(entry('d1', { occurredAt: '2026-12-05T04:30:00.000Z', note: 'plan' }));
    });

    it.each<{ case: string; second: Entry; deleteFirst?: boolean; throws: boolean }>([
      { case: 'a second expected charge for the date is refused', second: expected('x2', '2026-12-16'), throws: true },
      { case: 'also when the first was deleted', second: expected('x2', '2026-12-16'), deleteFirst: true, throws: true },
      { case: 'the next charge date is free', second: expected('x2', '2027-01-16'), throws: false },
      { case: 'another subscription is free', second: expected('x2', '2026-12-16', link('2026-12-16', 'sub2')), throws: false },
      { case: 'a real debit may link to the same date', second: entry('x2', link('2026-12-16')), throws: false },
    ])('$case', async ({ second, deleteFirst, throws }) => {
      const repo = await seeded();
      await repo.insert(expected('x1', '2026-12-16'), NOW);
      if (deleteFirst) await repo.softDelete('x1', NOW);
      if (throws) await expect(repo.insert(second, NOW)).rejects.toBeInstanceOf(DuplicateExpectedChargeError);
      else await expect(repo.insert(second, NOW)).resolves.toBeUndefined();
    });

    it('a patch that moves an expected charge to a taken date is refused, and changes nothing', async () => {
      const repo = await seeded();
      await repo.insert(expected('x1', '2026-12-16'), NOW);
      await repo.insert(expected('x2', '2027-01-16'), NOW);
      await expect(repo.update('x2', link('2026-12-16'), NOW)).rejects.toBeInstanceOf(DuplicateExpectedChargeError);
      expect(await repo.get('x2')).toEqual(expected('x2', '2027-01-16'));
    });

    it('a field that is undefined in a patch is left alone', async () => {
      const repo = await seeded();
      await repo.insert(expected('x1', '2026-12-16', { note: 'plan' }), NOW);
      await repo.update('x1', { subscription: undefined, note: undefined, overspend: true }, NOW);
      expect(await repo.get('x1')).toEqual(expected('x1', '2026-12-16', { note: 'plan', overspend: true }));
    });

    it('a write to a missing or deleted entry throws EntryNotFoundError', async () => {
      const repo = await seeded();
      await repo.softDelete('d1', NOW);
      for (const id of ['d1', 'nope']) {
        await expect(repo.update(id, { note: 'x' }, NOW)).rejects.toBeInstanceOf(EntryNotFoundError);
        await expect(repo.updateIf(id, 'confirmed', { note: 'x' }, NOW)).rejects.toBeInstanceOf(EntryNotFoundError);
        await expect(repo.softDelete(id, NOW)).rejects.toBeInstanceOf(EntryNotFoundError);
      }
    });
  });
}
