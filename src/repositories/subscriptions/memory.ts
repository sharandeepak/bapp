import type { EntriesRepository } from '@/repositories/entries';
import type { Subscription } from '@/types/subscriptions';

import { SubscriptionNotFoundError, type ChargeWrite, type SubscriptionPatch, type SubscriptionsRepository } from './index';

const soonestFirst = (a: Subscription, b: Subscription) =>
  a.nextChargeOn < b.nextChargeOn ? -1 : a.nextChargeOn > b.nextChargeOn ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export class MemorySubscriptionsRepository implements SubscriptionsRepository {
  private readonly rows = new Map<string, Subscription>();
  /** Ids of deleted rows. They stay taken, as the primary key does in SQLite. */
  private readonly deleted = new Set<string>();

  constructor(private readonly entries: Pick<EntriesRepository, 'insert' | 'update'>) {}

  async list(): Promise<Subscription[]> {
    return [...this.rows.values()].sort(soonestFirst).map((s) => structuredClone(s));
  }

  async get(id: string): Promise<Subscription | null> {
    const row = this.rows.get(id);
    return row ? structuredClone(row) : null;
  }

  async insert(subscription: Subscription, now: string): Promise<void> {
    if (this.rows.has(subscription.id) || this.deleted.has(subscription.id)) throw new Error(`Subscription ${subscription.id} already exists`);
    this.rows.set(subscription.id, structuredClone({ ...subscription, createdAt: now, updatedAt: now }));
  }

  async update(id: string, patch: SubscriptionPatch, now: string): Promise<void> {
    this.rows.set(id, this.patched(id, patch, now));
  }

  async recordCharge(id: string, patch: SubscriptionPatch, charge: ChargeWrite, now: string): Promise<void> {
    const next = this.patched(id, patch, now);
    // The ledger write can fail; the subscription changes only after it.
    if (charge.kind === 'insert') await this.entries.insert(charge.entry, now);
    else await this.entries.update(charge.entryId, charge.patch, now);
    this.rows.set(id, next);
  }

  async softDelete(id: string, _now: string): Promise<void> {
    if (!this.rows.delete(id)) throw new SubscriptionNotFoundError(id);
    this.deleted.add(id);
  }

  private patched(id: string, patch: SubscriptionPatch, now: string): Subscription {
    const row = this.rows.get(id);
    if (!row) throw new SubscriptionNotFoundError(id);
    // An undefined field is left alone, as Drizzle does.
    const set = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    return structuredClone({ ...row, ...set, updatedAt: now });
  }
}
