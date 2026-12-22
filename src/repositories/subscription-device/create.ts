import type { Db } from '@/repositories/db/types';

import type { SubscriptionDeviceRepository } from './index';
import { SqliteSubscriptionDeviceRepository } from './sqlite';

export function createSubscriptionDeviceRepository(db: Db): SubscriptionDeviceRepository {
  return new SqliteSubscriptionDeviceRepository(db);
}
