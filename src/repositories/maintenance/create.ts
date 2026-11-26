import type { Db } from '@/repositories/db/types';

import type { MaintenanceRepository } from './index';
import { MemoryMaintenanceRepository } from './memory';

/** The app's export and reset. PR7 swaps in the SQLite version. */
export function createMaintenanceRepository(_db: Db): MaintenanceRepository {
  return new MemoryMaintenanceRepository();
}
