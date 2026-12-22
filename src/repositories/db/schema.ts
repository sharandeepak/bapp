// Drizzle tables. Follow SPEC.md section 3 so a later move to Postgres stays simple:
// UUID text keys, integer paise, ISO 8601 UTC text times, text enums with CHECK,
// and created_at, updated_at, deleted_at on every synced table.
//
// Sync scope for a later cloud move:
// - wallets, entries: synced. Rows newer than the last sync push up by updated_at.
// - tracked_accounts: synced later, with wallets.
// - subscriptions: synced later, with wallets and entries.
// - payment_signals, settings, subscription_device: device only. They describe this phone (its SMS
//   inbox, its haptics, its alarms), never sync.
import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const timestamps = {
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
};

export const wallets = sqliteTable(
  'wallets',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    icon: text('icon').notNull(),
    colorKey: text('color_key').notNull(),
    categoryTag: text('category_tag'),
    monthlyAmount: integer('monthly_amount').notNull(),
    unusedMoney: text('unused_money').notNull(),
    period: text('period').notNull().default('monthly'),
    isSystem: integer('is_system', { mode: 'boolean' }).notNull().default(false),
    sortOrder: integer('sort_order').notNull(),
    archivedAt: text('archived_at'),
    ...timestamps,
  },
  (t) => [
    check('wallets_color_key', sql`${t.colorKey} in ('lavender', 'apricot', 'teal', 'lime', 'coral', 'sky', 'rose', 'sand')`),
    check('wallets_category_tag', sql`${t.categoryTag} is null or ${t.categoryTag} in ('food', 'groceries', 'entertainment', 'travel', 'shopping', 'bills', 'health')`),
    check('wallets_monthly_amount', sql`${t.monthlyAmount} >= 0`),
    check('wallets_unused_money', sql`${t.unusedMoney} in ('expire', 'carry')`),
    check('wallets_period', sql`${t.period} in ('monthly')`),
  ],
);

export const entries = sqliteTable(
  'entries',
  {
    id: text('id').primaryKey(),
    walletId: text('wallet_id')
      .notNull()
      .references(() => wallets.id),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    amount: integer('amount').notNull(),
    periodKey: text('period_key').notNull(),
    occurredAt: text('occurred_at').notNull(),
    resolvedAt: text('resolved_at'),
    source: text('source').notNull(),
    verification: text('verification'),
    merchantUpiId: text('merchant_upi_id'),
    merchantName: text('merchant_name'),
    merchantMcc: text('merchant_mcc'),
    upiRef: text('upi_ref'),
    smsId: text('sms_id'),
    note: text('note'),
    overspend: integer('overspend', { mode: 'boolean' }).notNull().default(false),
    // Set together on a linked or expected charge. No foreign key: a deleted subscription keeps its charges.
    subscriptionId: text('subscription_id'),
    subscriptionChargeOn: text('subscription_charge_on'),
    ...timestamps,
  },
  (t) => [
    check('entries_kind', sql`${t.kind} in ('credit', 'expire', 'debit', 'adjust')`),
    check('entries_status', sql`${t.status} in ('pending', 'confirmed', 'cancelled')`),
    check('entries_source', sql`${t.source} in ('cycle', 'qr', 'manual', 'sms', 'notification', 'email', 'subscription')`),
    check('entries_verification', sql`${t.verification} is null or ${t.verification} in ('sms', 'email', 'notification', 'auto', 'manual')`),
    check('entries_amount', sql`${t.kind} = 'adjust' or ${t.amount} >= 0`),
    // Wallet detail list and filters. `id` is the cursor tie-break, so a page reads the index in order
    // (SQLite scans it backwards for newest first).
    index('entries_wallet_occurred').on(t.walletId, t.occurredAt, t.id),
    // Activity tab and Home recent entries: every wallet, newest first.
    index('entries_occurred').on(t.occurredAt, t.id),
    // Pending holds for SMS matching.
    index('entries_status_created').on(t.status, t.createdAt),
    // Cycle idempotency: one credit and one expire per wallet and period.
    uniqueIndex('entries_cycle_once')
      .on(t.walletId, t.kind, t.periodKey)
      .where(sql`kind in ('credit', 'expire')`),
    // One SMS, one entry.
    uniqueIndex('entries_upi_ref').on(t.upiRef).where(sql`upi_ref is not null`),
    // A subscription's charges, for its detail screen and the spend chart.
    index('entries_subscription').on(t.subscriptionId, t.subscriptionChargeOn),
    // One expected charge per charge date. A deleted one still holds the slot, so it is not written again.
    uniqueIndex('entries_expected_once')
      .on(t.subscriptionId, t.subscriptionChargeOn)
      .where(sql`source = 'subscription'`),
  ],
);

/**
 * Payment signals: bank debit SMS and UPI app notifications. Only parsed fields are stored, never
 * the text. Device only. Notification ids start with `n-`, so they never clash with Android SMS ids.
 */
export const paymentSignals = sqliteTable(
  'payment_signals',
  {
    id: text('id').primaryKey(), // Android SMS id, "n-<app>-<unique>" for a notification, "e-<mailbox>-<message>" for a bank email
    receivedAt: text('received_at').notNull(),
    sender: text('sender').notNull(),
    amount: integer('amount').notNull(),
    payeeUpiId: text('payee_upi_id'),
    payeeName: text('payee_name'),
    upiRef: text('upi_ref'),
    status: text('status').notNull(),
    // No foreign key: rebuilding `entries` (a CHECK change) must not trip over signal rows, and
    // SQLite cannot turn keys off inside a migration. The repository checks the entry exists.
    entryId: text('entry_id'),
    source: text('source').notNull().default('sms'),
    app: text('app'), // UPI app id for a notification, null for an SMS
    pairedId: text('paired_id'), // the other source's signal for the same payment
    bankId: text('bank_id'), // supported bank, when known
    accountLast4: text('account_last4'), // when the signal names the account
    mailboxId: text('mailbox_id'), // bank email only
    messageId: text('message_id'), // bank email only: the provider's message id
    ...timestamps,
  },
  (t) => [
    // held: a debit from an account you have not answered "Track its debits?" for (tracked accounts).
    check('payment_signals_status', sql`${t.status} in ('matched', 'unassigned', 'assigned', 'ignored', 'held')`),
    check('payment_signals_amount', sql`${t.amount} > 0`),
    check('payment_signals_source', sql`${t.source} in ('sms', 'notification', 'email')`),
    check('payment_signals_app', sql`${t.app} is null or ${t.app} in ('gpay', 'phonepe', 'paytm', 'cred', 'bhim')`),
    index('payment_signals_status_received').on(t.status, t.receivedAt),
    // Duplicate rule: signals that arrived within 10 minutes of a new one.
    index('payment_signals_received').on(t.receivedAt),
    // Same signal read twice: one lookup by UPI reference per read.
    index('payment_signals_upi_ref').on(t.upiRef),
  ],
);

/** SPEC.md section 3: every bank account seen in a signal, and whether its debits count. Syncs with wallets later. */
export const trackedAccounts = sqliteTable(
  'tracked_accounts',
  {
    bankId: text('bank_id').notNull(),
    accountLast4: text('account_last4').notNull(),
    state: text('state').notNull(),
    firstSeenAt: text('first_seen_at').notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.bankId, t.accountLast4] }), check('tracked_accounts_state', sql`${t.state} in ('tracked', 'ignored', 'undecided')`)],
);

/** Device only. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(), // JSON
  updatedAt: text('updated_at').notNull(),
});

/** Paid plans and free trials. Syncs later, with wallets and entries. */
export const subscriptions = sqliteTable(
  'subscriptions',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    serviceKey: text('service_key'),
    state: text('state').notNull(),
    price: integer('price').notNull(),
    cycle: text('cycle').notNull(),
    chargeDay: integer('charge_day').notNull(),
    nextChargeOn: text('next_charge_on').notNull(),
    trialEndsOn: text('trial_ends_on'),
    payMethod: text('pay_method').notNull(),
    upiApp: text('upi_app'),
    walletId: text('wallet_id')
      .notNull()
      .references(() => wallets.id),
    remindersOn: integer('reminders_on', { mode: 'boolean' }).notNull().default(true),
    reminders: text('reminders').notNull(), // JSON
    keptChargeOn: text('kept_charge_on'),
    cancelledAt: text('cancelled_at'),
    cancelChecks: text('cancel_checks'), // JSON
    source: text('source').notNull(),
    ...timestamps,
  },
  (t) => [
    check('subscriptions_state', sql`${t.state} in ('trial', 'active', 'cancelled')`),
    check('subscriptions_price', sql`${t.price} >= 0`),
    check('subscriptions_cycle', sql`${t.cycle} in ('weekly', 'monthly', 'quarterly', 'half_yearly', 'yearly')`),
    check('subscriptions_charge_day', sql`${t.chargeDay} between 1 and 31`),
    check('subscriptions_pay_method', sql`${t.payMethod} in ('upi_autopay', 'card', 'app_store', 'other')`),
    check('subscriptions_upi_app', sql`${t.upiApp} is null or ${t.upiApp} in ('gpay', 'phonepe', 'paytm', 'cred', 'bhim')`),
    check('subscriptions_source', sql`${t.source} in ('manual', 'detected')`),
    // The tab lists by the soonest charge.
    index('subscriptions_next_charge').on(t.nextChargeOn, t.id),
  ],
);

/** Device only: the reminders and the calendar event this phone holds for one charge. */
export const subscriptionDevice = sqliteTable(
  'subscription_device',
  {
    subscriptionId: text('subscription_id').notNull(),
    chargeOn: text('charge_on').notNull(),
    reminders: text('reminders').notNull(), // JSON
    missedAt: text('missed_at'),
    eventId: text('event_id'),
    event: text('event'), // JSON
    eventGone: integer('event_gone', { mode: 'boolean' }).notNull().default(false),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.subscriptionId, t.chargeOn] })],
);
