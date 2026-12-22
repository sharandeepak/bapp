// Shared case tables for every SubscriptionDeviceRepository. SPEC.md section 3: subscription_device.
import type { ChargeOnDevice } from '@/types/subscriptions';

import type { SubscriptionDeviceRepository } from './index';

const NOW = '2026-12-01T04:30:00.000Z';
const row = (subscriptionId: string, chargeOn: string, over: Partial<ChargeOnDevice> = {}): ChargeOnDevice => ({
  subscriptionId, chargeOn, reminders: [], missedAt: null, eventId: null, event: null, eventGone: false, ...over,
});

export function describeSubscriptionDeviceContract(name: string, make: () => SubscriptionDeviceRepository) {
  const full = row('a', '2026-12-16', {
    reminders: [{ id: 'r1', at: NOW, alarm: true, title: 'Netflix', body: '₹149', checked: false }],
    missedAt: NOW,
    eventId: 'e1',
    event: { title: 'Netflix', day: '2026-12-16', alertMinutes: [780] },
    eventGone: true,
  });

  describe(name, () => {
    it('reads rows back by subscription, soonest charge first', async () => {
      const repo = make();
      await repo.save([row('b', '2026-12-01'), row('a', '2027-01-16'), full], NOW);
      expect(await repo.list()).toEqual([full, row('a', '2027-01-16'), row('b', '2026-12-01')]);
      expect(await repo.list('b')).toEqual([row('b', '2026-12-01')]);
      expect(await repo.list('nope')).toEqual([]);
    });

    it('saving a charge again replaces it', async () => {
      const repo = make();
      await repo.save([full], NOW);
      await repo.save([row('a', '2026-12-16')], NOW);
      expect(await repo.list()).toEqual([row('a', '2026-12-16')]);
    });

    it('removes only the named charges of that subscription, and clear removes the rest', async () => {
      const repo = make();
      await repo.save([full, row('a', '2027-01-16'), row('b', '2026-12-16')], NOW);
      await repo.remove('a', ['2026-12-16', '2030-01-01']);
      await repo.remove('b', []);
      expect((await repo.list()).map((r) => `${r.subscriptionId} ${r.chargeOn}`)).toEqual(['a 2027-01-16', 'b 2026-12-16']);
      await repo.clear();
      expect(await repo.list()).toEqual([]);
    });
  });
}
