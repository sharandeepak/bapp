import type { EntryFieldsPatch } from '@/repositories/entries';
import type { Entry } from '@/types/ledger';
import type { Subscription } from '@/types/subscriptions';

export type SubscriptionPatch = Partial<Omit<Subscription, 'id' | 'createdAt' | 'updatedAt'>>;

/** What a charge does to the ledger: an expected charge to insert, or a debit already there to link. */
export type ChargeWrite = { kind: 'insert'; entry: Entry } | { kind: 'link'; entryId: string; patch: EntryFieldsPatch };

export class SubscriptionNotFoundError extends Error {
  constructor(readonly subscriptionId: string) {
    super('This subscription no longer exists.');
    this.name = 'SubscriptionNotFoundError';
  }
}

/**
 * Storage for subscriptions (SPEC.md section 3). Soft-deleted rows are never returned. Each method
 * is one atomic write, so a cloud version can map it to one server call.
 */
export interface SubscriptionsRepository {
  /** Every subscription, cancelled ones included, soonest charge first, then `id`. */
  list(): Promise<Subscription[]>;
  get(id: string): Promise<Subscription | null>;
  /** Throws when the id exists. `createdAt` and `updatedAt` are set to `now`. */
  insert(subscription: Subscription, now: string): Promise<void>;
  /** Throws `SubscriptionNotFoundError` when the id is missing. */
  update(id: string, patch: SubscriptionPatch, now: string): Promise<void>;
  /**
   * Writes a charge and patches its subscription in one transaction. Writes neither, and throws, as
   * `EntriesRepository` does: `DuplicateExpectedChargeError` for a second expected charge, and
   * `EntryNotFoundError` for a missing entry. Throws `SubscriptionNotFoundError` when `id` is missing.
   */
  recordCharge(id: string, patch: SubscriptionPatch, charge: ChargeWrite, now: string): Promise<void>;
  /** Its charges keep their link. Throws `SubscriptionNotFoundError` when the id is missing. */
  softDelete(id: string, now: string): Promise<void>;
}
