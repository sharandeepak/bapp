/**
 * Runs `work` with foreign keys off, then turns them on again, also when `work` fails.
 *
 * SQLite changes a CHECK only by rebuilding the table, and dropping `wallets` fails while `entries`
 * point at it. The generated SQL turns foreign keys off itself, but Drizzle runs every migration in
 * one transaction, where SQLite ignores that. So they go off before the transaction starts. A
 * rebuild copies every row, so no entry loses its wallet.
 */
export async function withoutForeignKeys<T>(exec: (sql: string) => unknown, work: () => T | Promise<T>): Promise<T> {
  await exec('PRAGMA foreign_keys = OFF;');
  try {
    return await work();
  } finally {
    await exec('PRAGMA foreign_keys = ON;');
  }
}
