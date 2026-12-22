import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import * as schema from './schema';

export const DATABASE_NAME = 'bapp.db';

export type AppDb = ExpoSQLiteDatabase<typeof schema> & { $client: SQLiteDatabase };

let opening: Promise<AppDb> | null = null;

/**
 * Opens the on-device database once and reuses it.
 * Async on purpose: on web the SQLite worker must finish loading before any query runs.
 */
export function openDb(): Promise<AppDb> {
  opening ??= (async () => {
    const sqlite = await openDatabaseAsync(DATABASE_NAME);
    await sqlite.execAsync('PRAGMA foreign_keys = ON;');
    return drizzle(sqlite, { schema });
  })();
  return opening;
}
