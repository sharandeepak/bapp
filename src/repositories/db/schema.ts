// Drizzle tables. Follow SPEC.md section 3 so a later move to Postgres stays simple:
// UUID text keys, integer paise, ISO 8601 UTC text times, text enums with CHECK.
import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(), // JSON
  updatedAt: text('updated_at').notNull(),
});
