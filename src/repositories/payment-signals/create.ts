import type { Db } from '@/repositories/db/types';
import type { EntriesRepository } from '@/repositories/entries';

import type { PaymentSignalsRepository } from './index';
import { SqlitePaymentSignalsRepository } from './sqlite';

/**
 * The app's payment signal store. The SQLite version writes `payment_signals` and `entries` through `db`
 * in one transaction, so it needs entries in SQLite too. `_entries` stays for the memory version's signature.
 */
export function createPaymentSignalsRepository(db: Db, _entries: EntriesRepository): PaymentSignalsRepository {
  return new SqlitePaymentSignalsRepository(db);
}
