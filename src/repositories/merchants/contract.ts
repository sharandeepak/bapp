// Shared case tables for every MerchantsRepository. PR4's sqlite.test.ts must run them too.
// SPEC.md A5: the app remembers your pick per merchant UPI ID.
import type { MerchantMemory } from '@/types/payments';
import type { MerchantNameMemory } from '@/types/signals';

import type { MerchantsRepository } from './index';

const NOW = '2026-12-01T04:30:00.000Z';

/** `make` returns a repository whose wallets `food` and `fun` already exist (SQLite foreign key). */
export function describeMerchantsContract(name: string, make: () => Promise<MerchantsRepository>) {
  describe(name, () => {
    it.each<{ case: string; writes: MerchantMemory[]; read: string; expected: MerchantMemory | null }>([
      { case: 'unknown UPI ID is null', writes: [], read: 'tea@okaxis', expected: null },
      { case: 'saved pick reads back', writes: [{ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' }], read: 'tea@okaxis', expected: { upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' } },
      { case: 'UPI ID is case-insensitive and stored lower-case', writes: [{ upiId: 'Tea@OKAXIS', walletId: 'food', lastName: 'Tea' }], read: 'TEA@okaxis', expected: { upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' } },
      {
        case: 'second pick replaces the first',
        writes: [{ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' }, { upiId: 'TEA@okaxis', walletId: 'fun', lastName: 'Tea Stall' }],
        read: 'tea@okaxis',
        expected: { upiId: 'tea@okaxis', walletId: 'fun', lastName: 'Tea Stall' },
      },
    ])('$case', async ({ writes, read, expected }) => {
      const repo = await make();
      for (const w of writes) await repo.upsert(w, NOW);
      expect(await repo.get(read)).toEqual(expected);
    });

    // SPEC.md section 5, payments made outside bapp: the card gets every remembered UPI ID.
    it.each<{ case: string; writes: MerchantMemory[]; expected: MerchantMemory[] }>([
      { case: 'list is empty with no picks', writes: [], expected: [] },
      {
        case: 'list returns every pick, lower-case, sorted by UPI ID',
        writes: [{ upiId: 'Zed@ybl', walletId: 'fun', lastName: 'Zed' }, { upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' }],
        expected: [{ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' }, { upiId: 'zed@ybl', walletId: 'fun', lastName: 'Zed' }],
      },
      {
        case: 'list keeps one row per UPI ID after a replace',
        writes: [{ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' }, { upiId: 'TEA@okaxis', walletId: 'fun', lastName: 'Tea' }],
        expected: [{ upiId: 'tea@okaxis', walletId: 'fun', lastName: 'Tea' }],
      },
    ])('$case', async ({ writes, expected }) => {
      const repo = await make();
      for (const w of writes) await repo.upsert(w, NOW);
      expect(await repo.list()).toEqual(expected);
    });

    // .scratch/payment-signals/spec.md: memory by normalised payee name, for signals with no UPI ID.
    it.each<{ case: string; writes: MerchantNameMemory[]; read: string; expected: MerchantNameMemory | null }>([
      { case: 'unknown name is null', writes: [], read: 'sharma tea stall', expected: null },
      { case: 'saved name reads back', writes: [{ nameKey: 'sharma tea stall', walletId: 'food', lastName: 'Sharma Tea Stall' }], read: 'sharma tea stall', expected: { nameKey: 'sharma tea stall', walletId: 'food', lastName: 'Sharma Tea Stall' } },
      {
        case: 'second pick for a name replaces the first',
        writes: [{ nameKey: 'sharma tea stall', walletId: 'food', lastName: 'Sharma Tea Stall' }, { nameKey: 'sharma tea stall', walletId: 'fun', lastName: 'SHARMA TEA STALL' }],
        read: 'sharma tea stall',
        expected: { nameKey: 'sharma tea stall', walletId: 'fun', lastName: 'SHARMA TEA STALL' },
      },
      { case: 'a name is not a UPI ID: name memory never answers get', writes: [{ nameKey: 'tea@okaxis', walletId: 'food', lastName: 'x' }], read: 'other', expected: null },
    ])('$case', async ({ writes, read, expected }) => {
      const repo = await make();
      for (const w of writes) await repo.upsertName(w, NOW);
      expect(await repo.getByName(read)).toEqual(expected);
    });

    // SPEC.md section 5, payments made outside bapp: the card gets every remembered payee name.
    it.each<{ case: string; writes: MerchantNameMemory[]; expected: MerchantNameMemory[] }>([
      { case: 'listNames is empty with no picks', writes: [], expected: [] },
      {
        case: 'listNames returns every name, sorted by name key',
        writes: [{ nameKey: 'zed store', walletId: 'fun', lastName: 'Zed Store' }, { nameKey: 'sharma tea stall', walletId: 'food', lastName: 'Sharma Tea Stall' }],
        expected: [{ nameKey: 'sharma tea stall', walletId: 'food', lastName: 'Sharma Tea Stall' }, { nameKey: 'zed store', walletId: 'fun', lastName: 'Zed Store' }],
      },
      {
        case: 'listNames keeps one row per name after a replace',
        writes: [{ nameKey: 'tea', walletId: 'food', lastName: 'Tea' }, { nameKey: 'tea', walletId: 'fun', lastName: 'TEA' }],
        expected: [{ nameKey: 'tea', walletId: 'fun', lastName: 'TEA' }],
      },
    ])('$case', async ({ writes, expected }) => {
      const repo = await make();
      for (const w of writes) await repo.upsertName(w, NOW);
      expect(await repo.listNames()).toEqual(expected);
    });

    it('name memory and UPI memory are separate', async () => {
      const repo = await make();
      await repo.upsertName({ nameKey: 'tea', walletId: 'food', lastName: 'Tea' }, NOW);
      expect(await repo.get('tea')).toBeNull();
      expect(await repo.list()).toEqual([]);
      await repo.upsert({ upiId: 'tea@okaxis', walletId: 'fun', lastName: 'Tea' }, NOW);
      expect(await repo.listNames()).toEqual([{ nameKey: 'tea', walletId: 'food', lastName: 'Tea' }]);
    });
  });
}
