import type { Db } from '@/repositories/db/types';

import type { MerchantsRepository } from './index';
import { SqliteMerchantsRepository } from './sqlite';

export function createMerchantsRepository(db: Db): MerchantsRepository {
  return new SqliteMerchantsRepository(db);
}
