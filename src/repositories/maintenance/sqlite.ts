import { paymentSignals, entries, merchantMemory, merchantNames, settings, trackedAccounts, wallets } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';

import type { MaintenanceRepository } from './index';

/**
 * Export and reset over every app table. Rows keep every column, soft-deleted ones included, so
 * an export is a full copy. Settings values are stored as JSON text and exported decoded.
 */
export class SqliteMaintenanceRepository implements MaintenanceRepository {
  constructor(private readonly db: Db) {}

  async exportAll(): Promise<Record<string, unknown[]>> {
    // One read transaction, so the tables agree with each other.
    return this.db.transaction((tx) => ({
      wallets: tx.select().from(wallets).orderBy(wallets.sortOrder, wallets.id).all(),
      entries: tx.select().from(entries).orderBy(entries.occurredAt, entries.id).all(),
      merchant_memory: tx.select().from(merchantMemory).orderBy(merchantMemory.upiId).all(),
      merchant_names: tx.select().from(merchantNames).orderBy(merchantNames.nameKey).all(),
      payment_signals: tx.select().from(paymentSignals).orderBy(paymentSignals.receivedAt, paymentSignals.id).all(),
      tracked_accounts: tx.select().from(trackedAccounts).orderBy(trackedAccounts.bankId, trackedAccounts.accountLast4).all(),
      settings: tx
        .select()
        .from(settings)
        .orderBy(settings.key)
        .all()
        .map((row) => ({ ...row, value: JSON.parse(row.value) as unknown })),
    }));
  }

  async resetAll(): Promise<void> {
    // Children before parents, for the foreign keys. One transaction: all or nothing.
    this.db.transaction((tx) => {
      tx.delete(paymentSignals).run();
      tx.delete(trackedAccounts).run();
      tx.delete(merchantMemory).run();
      tx.delete(merchantNames).run();
      tx.delete(entries).run();
      tx.delete(wallets).run();
      tx.delete(settings).run();
    });
  }
}
