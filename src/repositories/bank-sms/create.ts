import type { Db } from '@/repositories/db/types';
import type { EntriesRepository } from '@/repositories/entries';

import type { BankSmsRepository } from './index';
import { SqliteBankSmsRepository } from './sqlite';

/**
 * The app's bank SMS store. The SQLite version writes `bank_sms` and `entries` through `db` in one
 * transaction, so it needs entries in SQLite too (PR3). `_entries` stays for the memory version's signature.
 */
export function createBankSmsRepository(db: Db, _entries: EntriesRepository): BankSmsRepository {
  return new SqliteBankSmsRepository(db);
}
