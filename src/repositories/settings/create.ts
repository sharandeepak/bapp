import type { Db } from '@/repositories/db/types';

import type { SettingsRepository } from './index';
import { SqliteSettingsRepository } from './sqlite';

export function createSettingsRepository(db: Db): SettingsRepository {
  return new SqliteSettingsRepository(db);
}
