import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import type * as schema from './schema';

/**
 * Any synchronous SQLite Drizzle database with our schema.
 * The app uses expo-sqlite. Repository tests use better-sqlite3 in memory.
 */
export type Db = BaseSQLiteDatabase<'sync', any, typeof schema>;
