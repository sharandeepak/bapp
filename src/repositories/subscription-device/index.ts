import type { ChargeOnDevice, LocalDate } from '@/types/subscriptions';

/**
 * What this phone holds for each charge (SPEC.md section 3, `subscription_device`): the reminders
 * scheduled and the calendar event. Device only: a new phone rebuilds it from `subscriptions`.
 */
export interface SubscriptionDeviceRepository {
  /** One subscription's charges, or every one, by subscription, then soonest charge first. */
  list(subscriptionId?: string): Promise<ChargeOnDevice[]>;
  /** Writes the rows, replacing those with the same subscription and charge date. One transaction. */
  save(rows: ChargeOnDevice[], now: string): Promise<void>;
  /** Drops those charges of one subscription. A date with no row is skipped. */
  remove(subscriptionId: string, chargesOn: LocalDate[]): Promise<void>;
  /** Drops every row (Reset app). */
  clear(): Promise<void>;
}
