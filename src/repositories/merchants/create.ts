import type { Db } from '@/repositories/db/types';

import type { MerchantsRepository } from './index';
import { MemoryMerchantsRepository } from './memory';

/** The app's merchant memory. PR4 swaps in the SQLite version. */
export function createMerchantsRepository(_db: Db): MerchantsRepository {
  return new MemoryMerchantsRepository();
}
