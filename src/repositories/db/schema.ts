// Drizzle tables. Follow SPEC.md section 3 so a later move to Postgres stays simple:
// UUID text keys, integer paise, ISO 8601 UTC text times, text enums with CHECK,
// and created_at, updated_at, deleted_at on every synced table.
//
// Sync scope for a later cloud move:
// - wallets, entries, merchant_memory: synced. Rows newer than the last sync push up by updated_at.
// - bank_sms, settings: device only. They describe this phone (its SMS inbox, its haptics), never sync.
import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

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
    check('entries_source', sql`${t.source} in ('cycle', 'qr', 'manual', 'sms')`),
    check('entries_verification', sql`${t.verification} is null or ${t.verification} in ('sms', 'auto', 'manual')`),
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

/** Only parsed fields are stored. The SMS body is never saved. Device only. */
export const bankSms = sqliteTable(
  'bank_sms',
  {
    id: text('id').primaryKey(), // Android SMS id
    receivedAt: text('received_at').notNull(),
    sender: text('sender').notNull(),
    amount: integer('amount').notNull(),
    payeeUpiId: text('payee_upi_id'),
    payeeName: text('payee_name'),
    upiRef: text('upi_ref'),
    status: text('status').notNull(),
    entryId: text('entry_id').references(() => entries.id),
    ...timestamps,
  },
  (t) => [
    check('bank_sms_status', sql`${t.status} in ('matched', 'unassigned', 'assigned', 'ignored')`),
    check('bank_sms_amount', sql`${t.amount} > 0`),
    index('bank_sms_status_received').on(t.status, t.receivedAt),
  ],
);

/** Device only. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(), // JSON
  updatedAt: text('updated_at').notNull(),
});
