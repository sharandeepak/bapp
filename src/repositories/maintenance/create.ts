import type { Db } from '@/repositories/db/types';

import type { MaintenanceRepository } from './index';
import { SqliteMaintenanceRepository } from './sqlite';

/** The app's export and reset. */
export function createMaintenanceRepository(db: Db): MaintenanceRepository {
  return new SqliteMaintenanceRepository(db);
}
