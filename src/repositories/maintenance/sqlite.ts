import { entries, paymentSignals, settings, subscriptionDevice, subscriptions, trackedAccounts, wallets } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';

import type { MaintenanceRepository } from './index';

const decode = (json: string | null): unknown => (json === null ? null : JSON.parse(json));

/**
 * Export over every app table. Rows keep every column, soft-deleted ones included, so
 * an export is a full copy. Settings values are stored as JSON text and exported decoded.
 */
export class SqliteMaintenanceRepository implements MaintenanceRepository {
  constructor(private readonly db: Db) {}

  async exportAll(): Promise<Record<string, unknown[]>> {
    // One read transaction, so the tables agree with each other.
    return this.db.transaction((tx) => ({
      wallets: tx.select().from(wallets).orderBy(wallets.sortOrder, wallets.id).all(),
      entries: tx.select().from(entries).orderBy(entries.occurredAt, entries.id).all(),
      payment_signals: tx.select().from(paymentSignals).orderBy(paymentSignals.receivedAt, paymentSignals.id).all(),
      tracked_accounts: tx.select().from(trackedAccounts).orderBy(trackedAccounts.bankId, trackedAccounts.accountLast4).all(),
      // `reminders`, `cancel_checks` and `event` are JSON text, decoded like a setting's value.
      subscriptions: tx
        .select()
        .from(subscriptions)
        .orderBy(subscriptions.nextChargeOn, subscriptions.id)
        .all()
        .map((row) => ({ ...row, reminders: decode(row.reminders), cancelChecks: decode(row.cancelChecks) })),
      subscription_device: tx
        .select()
        .from(subscriptionDevice)
        .orderBy(subscriptionDevice.subscriptionId, subscriptionDevice.chargeOn)
        .all()
        .map((row) => ({ ...row, reminders: decode(row.reminders), event: decode(row.event) })),
      settings: tx
        .select()
        .from(settings)
        .orderBy(settings.key)
        .all()
        .map((row) => ({ ...row, value: JSON.parse(row.value) as unknown })),
    }));
  }
}
