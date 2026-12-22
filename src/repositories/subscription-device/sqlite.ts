import { and, asc, eq, inArray } from 'drizzle-orm';

import { subscriptionDevice } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import type { ChargeEvent, ChargeOnDevice, LocalDate, ScheduledReminder } from '@/types/subscriptions';

import type { SubscriptionDeviceRepository } from './index';

export class SqliteSubscriptionDeviceRepository implements SubscriptionDeviceRepository {
  constructor(private readonly db: Db) {}

  async list(subscriptionId?: string): Promise<ChargeOnDevice[]> {
    const rows = this.db
      .select()
      .from(subscriptionDevice)
      .where(subscriptionId === undefined ? undefined : eq(subscriptionDevice.subscriptionId, subscriptionId))
      .orderBy(asc(subscriptionDevice.subscriptionId), asc(subscriptionDevice.chargeOn))
      .all();
    return rows.map((r) => ({
      subscriptionId: r.subscriptionId,
      chargeOn: r.chargeOn,
      reminders: JSON.parse(r.reminders) as ScheduledReminder[],
      missedAt: r.missedAt,
      eventId: r.eventId,
      event: r.event === null ? null : (JSON.parse(r.event) as ChargeEvent),
      eventGone: r.eventGone,
    }));
  }

  async save(rows: ChargeOnDevice[], now: string): Promise<void> {
    if (rows.length === 0) return;
    this.db.transaction((tx) => {
      for (const { subscriptionId, chargeOn, ...rest } of rows) {
        const values = { ...rest, reminders: JSON.stringify(rest.reminders), event: rest.event === null ? null : JSON.stringify(rest.event), updatedAt: now };
        tx.insert(subscriptionDevice)
          .values({ subscriptionId, chargeOn, ...values, createdAt: now })
          .onConflictDoUpdate({ target: [subscriptionDevice.subscriptionId, subscriptionDevice.chargeOn], set: values })
          .run();
      }
    });
  }

  async remove(subscriptionId: string, chargesOn: LocalDate[]): Promise<void> {
    if (chargesOn.length === 0) return;
    this.db.delete(subscriptionDevice).where(and(eq(subscriptionDevice.subscriptionId, subscriptionId), inArray(subscriptionDevice.chargeOn, chargesOn))).run();
  }

  async clear(): Promise<void> {
    this.db.delete(subscriptionDevice).run();
  }
}
