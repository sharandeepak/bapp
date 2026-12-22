import type { ChargeOnDevice, LocalDate } from '@/types/subscriptions';

import type { SubscriptionDeviceRepository } from './index';

const keyOf = (r: Pick<ChargeOnDevice, 'subscriptionId' | 'chargeOn'>) => `${r.subscriptionId}|${r.chargeOn}`;

export class MemorySubscriptionDeviceRepository implements SubscriptionDeviceRepository {
  private readonly rows = new Map<string, ChargeOnDevice>();
  /** How many times `save` wrote rows, so a test can see that a wake with nothing new writes nothing. */
  saves = 0;

  async list(subscriptionId?: string): Promise<ChargeOnDevice[]> {
    return [...this.rows.values()]
      .filter((r) => subscriptionId === undefined || r.subscriptionId === subscriptionId)
      .sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1))
      .map((r) => structuredClone(r));
  }

  async save(rows: ChargeOnDevice[], _now: string): Promise<void> {
    if (rows.length === 0) return;
    this.saves += 1;
    for (const row of rows) this.rows.set(keyOf(row), structuredClone(row));
  }

  async remove(subscriptionId: string, chargesOn: LocalDate[]): Promise<void> {
    for (const chargeOn of chargesOn) this.rows.delete(keyOf({ subscriptionId, chargeOn }));
  }

  async clear(): Promise<void> {
    this.rows.clear();
  }
}
