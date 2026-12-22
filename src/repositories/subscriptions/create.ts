import type { Db } from '@/repositories/db/types';

import type { SubscriptionsRepository } from './index';
import { SqliteSubscriptionsRepository } from './sqlite';

export function createSubscriptionsRepository(db: Db): SubscriptionsRepository {
  return new SqliteSubscriptionsRepository(db);
}
