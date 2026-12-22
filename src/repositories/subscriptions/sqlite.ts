import { and, asc, eq, isNull } from 'drizzle-orm';

import { subscriptions } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import { insertEntryRow, patchEntryRow, type Tx } from '@/repositories/entries/sqlite-tx';
import type { UpiAppId } from '@/types/settings';
import type { BillingCycle, CancelChecks, PayMethod, ReminderOffset, Subscription, SubscriptionState } from '@/types/subscriptions';

import { SubscriptionNotFoundError, type ChargeWrite, type SubscriptionPatch, type SubscriptionsRepository } from './index';

type Row = typeof subscriptions.$inferSelect;

const live = isNull(subscriptions.deletedAt);

function toSubscription({ deletedAt: _deletedAt, ...row }: Row): Subscription {
  return {
    ...row,
    state: row.state as SubscriptionState,
    cycle: row.cycle as BillingCycle,
    payMethod: row.payMethod as PayMethod,
    upiApp: row.upiApp as UpiAppId | null,
    reminders: JSON.parse(row.reminders) as ReminderOffset[],
    cancelChecks: row.cancelChecks === null ? null : (JSON.parse(row.cancelChecks) as CancelChecks),
    source: row.source as Subscription['source'],
  };
}

/** The two JSON columns of a patch, encoded. A field the patch leaves out stays out. */
function columns({ reminders, cancelChecks, ...rest }: SubscriptionPatch) {
  return {
    ...rest,
    ...(reminders === undefined ? null : { reminders: JSON.stringify(reminders) }),
    ...(cancelChecks === undefined ? null : { cancelChecks: cancelChecks === null ? null : JSON.stringify(cancelChecks) }),
  };
}

function patchRow(tx: Tx, id: string, patch: SubscriptionPatch & { deletedAt?: string }, now: string): void {
  const { deletedAt, ...fields } = patch;
  const found = tx
    .update(subscriptions)
    .set({ ...columns(fields), ...(deletedAt === undefined ? null : { deletedAt }), updatedAt: now })
    .where(and(eq(subscriptions.id, id), live))
    .returning({ id: subscriptions.id })
    .get();
  if (!found) throw new SubscriptionNotFoundError(id);
}

export class SqliteSubscriptionsRepository implements SubscriptionsRepository {
  constructor(private readonly db: Db) {}

  async list(): Promise<Subscription[]> {
    return this.db.select().from(subscriptions).where(live).orderBy(asc(subscriptions.nextChargeOn), asc(subscriptions.id)).all().map(toSubscription);
  }

  async get(id: string): Promise<Subscription | null> {
    const row = this.db.select().from(subscriptions).where(and(eq(subscriptions.id, id), live)).get();
    return row ? toSubscription(row) : null;
  }

  async insert(subscription: Subscription, now: string): Promise<void> {
    const { reminders, cancelChecks, ...row } = subscription;
    this.db
      .insert(subscriptions)
      .values({ ...row, reminders: JSON.stringify(reminders), cancelChecks: cancelChecks === null ? null : JSON.stringify(cancelChecks), createdAt: now, updatedAt: now })
      .run();
  }

  async update(id: string, patch: SubscriptionPatch, now: string): Promise<void> {
    this.db.transaction((tx) => patchRow(tx, id, patch, now));
  }

  async recordCharge(id: string, patch: SubscriptionPatch, charge: ChargeWrite, now: string): Promise<void> {
    this.db.transaction((tx) => {
      patchRow(tx, id, patch, now);
      if (charge.kind === 'insert') insertEntryRow(tx, charge.entry, now);
      else patchEntryRow(tx, charge.entryId, charge.patch, now);
    });
  }

  async softDelete(id: string, now: string): Promise<void> {
    this.db.transaction((tx) => patchRow(tx, id, { deletedAt: now }, now));
  }
}
