// Shared case tables for every MerchantsRepository. PR4's sqlite.test.ts must run them too.
// SPEC.md A5: the app remembers your pick per merchant UPI ID.
import type { MerchantMemory } from '@/types/payments';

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
  });
}
