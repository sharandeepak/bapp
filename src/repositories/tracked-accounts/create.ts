import type { Db } from '@/repositories/db/types';

import type { TrackedAccountsRepository } from './index';
import { SqliteTrackedAccountsRepository } from './sqlite';

export function createTrackedAccountsRepository(db: Db): TrackedAccountsRepository {
  return new SqliteTrackedAccountsRepository(db);
}
