import type { Db } from '@/repositories/db/types';
import type { EntriesRepository } from '@/repositories/entries';

import type { BankSmsRepository } from './index';
import { MemoryBankSmsRepository } from './memory';

/**
 * The app's bank SMS store. PR5 swaps in the SQLite version, which writes both tables through `db`
 * in one transaction. The memory version writes entries through `entries`.
 */
export function createBankSmsRepository(_db: Db, entries: EntriesRepository): BankSmsRepository {
  return new MemoryBankSmsRepository(entries);
}
