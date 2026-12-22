// Shared case tables for every SubscriptionsRepository. SPEC.md section 3: subscriptions.
import { DuplicateExpectedChargeError, EntryNotFoundError, type EntriesRepository } from '@/repositories/entries';
import { entry } from '@/repositories/entries/contract';
import type { Subscription } from '@/types/subscriptions';

import { SubscriptionNotFoundError, type SubscriptionPatch, type SubscriptionsRepository } from './index';

const T1 = '2026-12-01T04:30:00.000Z';
const T2 = '2026-12-02T04:30:00.000Z';

export const subscription = (id: string, over: Partial<Subscription> = {}): Subscription => ({
  id, name: id, serviceKey: null, state: 'active', price: 14900, cycle: 'monthly', chargeDay: 16, nextChargeOn: '2026-12-16', trialEndsOn: null,
  payMethod: 'card', upiApp: null, walletId: 'food', remindersOn: true,
  reminders: [{ daysBefore: 3, time: '09:00' }], keptChargeOn: null, cancelledAt: null, cancelChecks: null, source: 'manual', createdAt: T1, updatedAt: T1, ...over,
});

/** `make` returns the repository with the entries it writes to; the wallets `food` and `fun` exist. */
export function describeSubscriptionsContract(name: string, make: () => Promise<{ repo: SubscriptionsRepository; entries: EntriesRepository }>) {
  describe(`${name}: list and get`, () => {
    it('lists the soonest charge first, then by id, cancelled ones included', async () => {
      const { repo } = await make();
      for (const s of [subscription('c', { nextChargeOn: '2027-01-01' }), subscription('b'), subscription('a', { state: 'cancelled', cancelledAt: T1 })]) await repo.insert(s, T1);
      expect((await repo.list()).map((s) => s.id)).toEqual(['a', 'b', 'c']);
    });

    it('reads back every field', async () => {
      const { repo } = await make();
      const full = subscription('full', {
        serviceKey: 'netflix', state: 'trial', trialEndsOn: '2026-12-16', payMethod: 'upi_autopay', upiApp: 'gpay',
        remindersOn: false, reminders: [], keptChargeOn: '2026-12-16', cancelledAt: T1, cancelChecks: { merchant: true, autopay: false }, source: 'detected',
      });
      await repo.insert(full, T1);
      expect(await repo.get('full')).toEqual(full);
      expect(await repo.get('nope')).toBeNull();
    });

    it('a second row with the same id is refused, also when the first was deleted', async () => {
      const { repo } = await make();
      await repo.insert(subscription('a'), T1);
      await expect(repo.insert(subscription('a'), T1)).rejects.toThrow();
      await repo.softDelete('a', T2);
      await expect(repo.insert(subscription('a'), T1)).rejects.toThrow();
      expect([await repo.get('a'), await repo.list()]).toEqual([null, []]);
    });
  });

  describe(`${name}: update`, () => {
    it.each<{ case: string; patch: SubscriptionPatch }>([
      { case: 'plain fields', patch: { price: 19900, nextChargeOn: '2027-01-16' } },
      { case: 'reminders', patch: { reminders: [{ daysBefore: 7, time: '08:30' }] } },
      { case: 'cancel checks', patch: { state: 'cancelled', cancelledAt: T2, cancelChecks: { merchant: false, autopay: true } } },
      { case: 'cancel checks cleared', patch: { cancelChecks: null } },
    ])('$case', async ({ patch }) => {
      const { repo } = await make();
      await repo.insert(subscription('a'), T1);
      await repo.update('a', patch, T2);
      expect(await repo.get('a')).toEqual({ ...subscription('a'), ...patch, updatedAt: T2 });
    });

    it('a field that is undefined in a patch is left alone', async () => {
      const { repo } = await make();
      await repo.insert(subscription('a'), T1);
      await repo.update('a', { price: undefined, reminders: undefined, cancelChecks: undefined, name: 'b' }, T2);
      expect(await repo.get('a')).toEqual(subscription('a', { name: 'b', updatedAt: T2 }));
    });

    it('a missing or deleted id throws', async () => {
      const { repo } = await make();
      await repo.insert(subscription('a'), T1);
      await repo.softDelete('a', T2);
      expect(await repo.list()).toEqual([]);
      await expect(repo.update('a', { price: 1 }, T2)).rejects.toBeInstanceOf(SubscriptionNotFoundError);
      await expect(repo.softDelete('a', T2)).rejects.toBeInstanceOf(SubscriptionNotFoundError);
      await expect(repo.softDelete('nope', T2)).rejects.toBeInstanceOf(SubscriptionNotFoundError);
    });
  });

  describe(`${name}: recordCharge`, () => {
    const link = { id: 'a', chargeOn: '2026-12-16' };
    const expected = entry('x1', { source: 'subscription', verification: 'auto', subscription: link });
    const ADVANCE: SubscriptionPatch = { nextChargeOn: '2027-01-16' };

    async function seeded() {
      const made = await make();
      await made.repo.insert(subscription('a'), T1);
      await made.entries.insert(entry('debit'), T1);
      return made;
    }

    it('inserts an expected charge and moves the subscription', async () => {
      const { repo, entries } = await seeded();
      await repo.recordCharge('a', ADVANCE, { kind: 'insert', entry: expected }, T2);
      expect(await entries.get('x1')).toEqual(expected);
      expect((await repo.get('a'))?.nextChargeOn).toBe('2027-01-16');
    });

    it('links a debit and moves the subscription', async () => {
      const { repo, entries } = await seeded();
      await repo.recordCharge('a', ADVANCE, { kind: 'link', entryId: 'debit', patch: { subscription: link, walletId: 'fun' } }, T2);
      expect(await entries.get('debit')).toEqual(entry('debit', { walletId: 'fun', subscription: link }));
      expect((await repo.get('a'))?.nextChargeOn).toBe('2027-01-16');
    });

    it.each<{ case: string; id: string; write: (repo: SubscriptionsRepository) => Promise<void>; error: unknown }>([
      { case: 'a second expected charge', id: 'a', write: (r) => r.recordCharge('a', ADVANCE, { kind: 'insert', entry: { ...expected, id: 'x2' } }, T2), error: DuplicateExpectedChargeError },
      { case: 'a missing entry', id: 'a', write: (r) => r.recordCharge('a', ADVANCE, { kind: 'link', entryId: 'nope', patch: { subscription: link } }, T2), error: EntryNotFoundError },
      { case: 'a missing subscription', id: 'nope', write: (r) => r.recordCharge('nope', ADVANCE, { kind: 'link', entryId: 'debit', patch: { subscription: link } }, T2), error: SubscriptionNotFoundError },
    ])('$case throws and writes neither', async ({ write, error }) => {
      const { repo, entries } = await seeded();
      await entries.insert(expected, T1);
      await expect(write(repo)).rejects.toThrow(error as typeof Error);
      expect((await repo.get('a'))?.nextChargeOn).toBe('2026-12-16');
      expect(await entries.get('debit')).toEqual(entry('debit'));
      expect(await entries.get('x2')).toBeNull();
    });
  });
}

