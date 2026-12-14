// Drizzle tables. Follow SPEC.md section 3 so a later move to Postgres stays simple:
// UUID text keys, integer paise, ISO 8601 UTC text times, text enums with CHECK,
// and created_at, updated_at, deleted_at on every synced table.
//
// Sync scope for a later cloud move:
// - wallets, entries, merchant_memory, merchant_names: synced. Rows newer than the last sync push up by updated_at.
// - tracked_accounts: synced later, with wallets.
// - payment_signals, settings: device only. They describe this phone (its SMS inbox, its haptics), never sync.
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
    check('wallets_category_tag', sql`${t.categoryTag} is null or ${t.categoryTag} in ('food', 'groceries', 'entertainment', 'travel', 'shopping')`),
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
    ...timestamps,
  },
  (t) => [
    check('entries_kind', sql`${t.kind} in ('credit', 'expire', 'debit', 'adjust')`),
    check('entries_status', sql`${t.status} in ('pending', 'confirmed', 'cancelled')`),
    check('entries_source', sql`${t.source} in ('cycle', 'qr', 'manual', 'sms', 'notification', 'email')`),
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
  ],
);

export const merchantMemory = sqliteTable('merchant_memory', {
  upiId: text('upi_id').primaryKey(),
  walletId: text('wallet_id')
    .notNull()
    .references(() => wallets.id),
  lastName: text('last_name').notNull(),
  ...timestamps,
});

/**
 * Merchant memory by normalised payee name, for payments whose signal has no payee UPI ID (UPI app
 * notifications often carry only a name). Synced with merchant_memory.
 */
export const merchantNames = sqliteTable('merchant_names', {
  nameKey: text('name_key').primaryKey(),
  walletId: text('wallet_id')
    .notNull()
    .references(() => wallets.id),
  lastName: text('last_name').notNull(),
  ...timestamps,
});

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
