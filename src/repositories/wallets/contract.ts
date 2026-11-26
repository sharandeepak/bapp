// Shared case tables for every WalletsRepository. PR3's sqlite.test.ts must run them too.
import type { Wallet } from '@/types/ledger';

import type { WalletsRepository } from './index';

const NOW = '2026-12-01T04:30:00.000Z';

export function wallet(id: string, over: Partial<Wallet> = {}): Wallet {
  return {
    id, name: id, icon: '🍜', colorKey: 'lavender', categoryTag: null, monthlyAmount: 100000,
    unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null, ...over,
  };
}

export function describeWalletsContract(name: string, make: () => Promise<WalletsRepository>) {
  async function seeded() {
    const repo = await make();
    await repo.insert(wallet('fun', { sortOrder: 2 }), NOW);
    await repo.insert(wallet('food', { sortOrder: 1 }), NOW);
    await repo.insert(wallet('old', { sortOrder: 3, archivedAt: NOW }), NOW);
    await repo.insert(wallet('other', { sortOrder: 4, isSystem: true, monthlyAmount: 0 }), NOW);
    return repo;
  }

  describe(`${name}`, () => {
    it.each<{ case: string; includeArchived?: boolean; expected: string[] }>([
      { case: 'active wallets by sortOrder', expected: ['food', 'fun', 'other'] },
      { case: 'archived included on request', includeArchived: true, expected: ['food', 'fun', 'old', 'other'] },
    ])('$case', async ({ includeArchived, expected }) => {
      const repo = await seeded();
      expect((await repo.list({ includeArchived })).map((w) => w.id)).toEqual(expected);
    });

    it.each<{ case: string; id: string; expected: Wallet | null }>([
      { case: 'get returns every field', id: 'other', expected: wallet('other', { sortOrder: 4, isSystem: true, monthlyAmount: 0 }) },
      { case: 'get unknown is null', id: 'nope', expected: null },
    ])('$case', async ({ id, expected }) => {
      const repo = await seeded();
      expect(await repo.get(id)).toEqual(expected);
    });

    it('update patches only the given fields', async () => {
      const repo = await seeded();
      await repo.update('food', { monthlyAmount: 150000, categoryTag: 'food' }, NOW);
      expect(await repo.get('food')).toEqual(wallet('food', { sortOrder: 1, monthlyAmount: 150000, categoryTag: 'food' }));
    });

    it('duplicate id throws', async () => {
      const repo = await seeded();
      await expect(repo.insert(wallet('food'), NOW)).rejects.toThrow();
    });

    it('update of a missing id throws', async () => {
      const repo = await seeded();
      await expect(repo.update('nope', { name: 'x' }, NOW)).rejects.toThrow();
    });

    it('same sortOrder orders by id', async () => {
      const repo = await make();
      await repo.insert(wallet('b'), NOW);
      await repo.insert(wallet('a'), NOW);
      expect((await repo.list()).map((w) => w.id)).toEqual(['a', 'b']);
    });

    it('archive and restore through update', async () => {
      const repo = await seeded();
      await repo.update('food', { archivedAt: NOW }, NOW);
      expect((await repo.list()).map((w) => w.id)).toEqual(['fun', 'other']);
      await repo.update('food', { archivedAt: null }, NOW);
      expect((await repo.list()).map((w) => w.id)).toEqual(['food', 'fun', 'other']);
    });
  });
}
