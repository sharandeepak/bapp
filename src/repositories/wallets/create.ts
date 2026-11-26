import type { Db } from '@/repositories/db/types';

import type { WalletsRepository } from './index';
import { MemoryWalletsRepository } from './memory';

/** The app's wallets repository. PR3 swaps in the SQLite version. */
export function createWalletsRepository(_db: Db): WalletsRepository {
  return new MemoryWalletsRepository();
}
