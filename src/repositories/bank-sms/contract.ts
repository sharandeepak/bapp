// Shared case tables for every BankSmsRepository. memory.test.ts runs them now;
// PR5's sqlite.test.ts must run the same tables so both versions behave alike.
// SPEC.md section 3 (bank_sms), section 5 (outcomes), F3 (assign), section 12 (same SMS read twice).
import { DuplicateUpiRefError, type EntriesRepository } from '@/repositories/entries';
import { entry } from '@/repositories/entries/contract';
import type { BankSms } from '@/types/payments';

import type { BankSmsRepository } from './index';

const NOW = '2026-12-20T04:35:00.000Z';
const REF = '612345678901';

export function sms(id: string, over: Partial<BankSms> = {}): BankSms {
  return {
    id, receivedAt: '2026-12-20T04:31:00.000Z', sender: 'AX-HDFCBK', amount: 20000,
    payeeUpiId: 'tea@okaxis', payeeName: 'Sharma Tea', upiRef: REF, status: 'unassigned', entryId: null, ...over,
  };
}

const PENDING = entry('pay', { status: 'pending', source: 'qr', verification: null, amount: 20000, occurredAt: '2026-12-20T04:30:00.000Z' });
const CONFIRM = { status: 'confirmed', verification: 'sms', upiRef: REF, smsId: 's1', resolvedAt: NOW } as const;

/**
 * `make` returns both repositories over one store. Wallet `food` already exists
 * (SQLite needs it for the foreign key), and so does the pending debit `pay`.
 */
export function describeBankSmsContract(name: string, make: () => Promise<{ sms: BankSmsRepository; entries: EntriesRepository }>) {
  async function seeded() {
    const repos = await make();
    await repos.entries.insert(PENDING, NOW);
    return repos;
  }

  describe(`${name}: insert and read`, () => {
    it.each<{ case: string; second: BankSms; expected: boolean }>([
      { case: 'a new id is saved', second: sms('s2'), expected: true },
      { case: 'the same SMS read twice is skipped', second: sms('s1', { status: 'ignored' }), expected: false },
    ])('$case', async ({ second, expected }) => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await expect(repos.sms.insert(second, NOW)).resolves.toBe(expected);
      expect(await repos.sms.get('s1')).toEqual(sms('s1'));
    });

    it('listByStatus filters by status, newest first, ties by id', async () => {
      const repos = await seeded();
      await repos.sms.insert(sms('a', { receivedAt: '2026-12-20T04:00:00.000Z' }), NOW);
      await repos.sms.insert(sms('c', { receivedAt: '2026-12-20T05:00:00.000Z' }), NOW);
      await repos.sms.insert(sms('b', { receivedAt: '2026-12-20T05:00:00.000Z' }), NOW);
      await repos.sms.insert(sms('x', { status: 'ignored' }), NOW);
      expect((await repos.sms.listByStatus('unassigned')).map((s) => s.id)).toEqual(['c', 'b', 'a']);
    });

    it.each<{ case: string; id: string; expected: BankSms | null }>([
      { case: 'update patches status', id: 's1', expected: sms('s1', { status: 'ignored' }) },
    ])('$case', async ({ id, expected }) => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await repos.sms.update(id, { status: 'ignored' }, NOW);
      expect(await repos.sms.get(id)).toEqual(expected);
    });

    it.each<{ case: string; ids: string[]; upiRefs: string[]; expected: string[] }>([
      { case: 'listSeen finds a saved SMS by id', ids: ['s2'], upiRefs: [], expected: ['s2'] },
      { case: 'listSeen finds a saved SMS by UPI reference', ids: [], upiRefs: [REF], expected: ['s1'] },
      { case: 'listSeen matches id or reference, one row each, by id', ids: ['s1', 's2', 'nope'], upiRefs: [REF], expected: ['s1', 's2'] },
      { case: 'listSeen of unknown ids and references is empty', ids: ['nope'], upiRefs: ['699999999999'], expected: [] },
      { case: 'listSeen of nothing is empty', ids: [], upiRefs: [], expected: [] },
      { case: 'listSeen splits long lists into batches', ids: Array.from({ length: 1200 }, (_, i) => `x${i}`).concat('s2'), upiRefs: [], expected: ['s2'] },
    ])('$case', async ({ ids, upiRefs, expected }) => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await repos.sms.insert(sms('s2', { upiRef: null }), NOW);
      expect((await repos.sms.listSeen(ids, upiRefs)).map((s) => s.id)).toEqual(expected);
    });

    it('update of a missing id throws', async () => {
      const repos = await seeded();
      await expect(repos.sms.update('nope', { status: 'ignored' }, NOW)).rejects.toThrow();
    });
  });

  describe(`${name}: insertMatched`, () => {
    it('saves the SMS as matched and confirms its entry', async () => {
      const repos = await seeded();
      await expect(repos.sms.insertMatched(sms('s1', { status: 'matched', entryId: 'pay' }), CONFIRM, NOW)).resolves.toBe(true);
      expect(await repos.sms.get('s1')).toEqual(sms('s1', { status: 'matched', entryId: 'pay' }));
      expect(await repos.entries.get('pay')).toEqual({ ...PENDING, ...CONFIRM });
    });

    it('the same SMS read twice writes nothing', async () => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1', { upiRef: null }), NOW);
      await expect(repos.sms.insertMatched(sms('s1', { status: 'matched', entryId: 'pay' }), CONFIRM, NOW)).resolves.toBe(false);
      expect(await repos.entries.get('pay')).toEqual(PENDING);
    });

    it.each<{ case: string; entryId: string; error: unknown }>([
      { case: 'UPI reference used by another entry throws and writes nothing', entryId: 'pay', error: DuplicateUpiRefError },
      { case: 'missing entry throws and writes nothing', entryId: 'nope', error: Error },
    ])('$case', async ({ entryId, error }) => {
      const repos = await seeded();
      await repos.entries.insert(entry('other', { upiRef: REF }), NOW);
      await expect(repos.sms.insertMatched(sms('s1', { status: 'matched', entryId }), CONFIRM, NOW)).rejects.toThrow(error as typeof Error);
      expect(await repos.sms.get('s1')).toBeNull();
      expect(await repos.entries.get('pay')).toEqual(PENDING);
    });
  });

  describe(`${name}: assign`, () => {
    const assigned = entry('manual', { source: 'sms', verification: 'sms', amount: 20000, upiRef: REF, smsId: 's1' });

    it('inserts the debit and marks the SMS assigned', async () => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await repos.sms.assign('s1', assigned, NOW);
      expect(await repos.sms.get('s1')).toEqual(sms('s1', { status: 'assigned', entryId: 'manual' }));
      expect(await repos.entries.get('manual')).toEqual(assigned);
    });

    it('missing SMS throws and inserts no entry', async () => {
      const repos = await seeded();
      await expect(repos.sms.assign('nope', assigned, NOW)).rejects.toThrow();
      expect(await repos.entries.get('manual')).toBeNull();
    });

    it('UPI reference used by another entry throws and leaves the SMS unassigned', async () => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await repos.entries.update('pay', { upiRef: REF }, NOW);
      await expect(repos.sms.assign('s1', assigned, NOW)).rejects.toThrow(DuplicateUpiRefError);
      expect(await repos.sms.get('s1')).toEqual(sms('s1'));
    });
  });
}
