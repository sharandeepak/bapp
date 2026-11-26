import type { Db } from '@/repositories/db/types';

import type { EntriesRepository } from './index';
import { SqliteEntriesRepository } from './sqlite';

/** The app's entries repository. */
export function createEntriesRepository(db: Db): EntriesRepository {
  return new SqliteEntriesRepository(db);
}
