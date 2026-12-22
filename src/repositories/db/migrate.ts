import { migrate } from 'drizzle-orm/expo-sqlite/migrator';

import migrations from '@/drizzle/migrations';

import type { AppDb } from './client';
import { withoutForeignKeys } from './foreign-keys';

/** Brings the on-device database up to date. Run it before any repository reads. */
export function runMigrations(db: AppDb): Promise<void> {
  return withoutForeignKeys((sql) => db.$client.execAsync(sql), () => migrate(db, migrations));
}
