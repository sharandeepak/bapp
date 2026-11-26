import type { Db } from '@/repositories/db/types';

import type { EntriesRepository } from './index';
import { MemoryEntriesRepository } from './memory';

/** The app's entries repository. PR3 swaps in the SQLite version. */
export function createEntriesRepository(_db: Db): EntriesRepository {
  return new MemoryEntriesRepository();
}
