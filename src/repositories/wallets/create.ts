import type { Db } from '@/repositories/db/types';

import type { WalletsRepository } from './index';
import { SqliteWalletsRepository } from './sqlite';

/** The app's wallets repository. */
export function createWalletsRepository(db: Db): WalletsRepository {
  return new SqliteWalletsRepository(db);
}
