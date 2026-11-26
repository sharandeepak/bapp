import { eq } from 'drizzle-orm';

import { settings } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import type { SettingKey, Settings } from '@/types/settings';

import type { SettingsRepository } from './index';

export class SqliteSettingsRepository implements SettingsRepository {
  constructor(private readonly db: Db) {}

  async get<K extends SettingKey>(key: K): Promise<Settings[K] | null> {
    const row = await this.db.select().from(settings).where(eq(settings.key, key)).get();
    return row ? (JSON.parse(row.value) as Settings[K]) : null;
  }

  async set<K extends SettingKey>(key: K, value: Settings[K], now: string): Promise<void> {
    const json = JSON.stringify(value);
    await this.db
      .insert(settings)
      .values({ key, value: json, updatedAt: now })
      .onConflictDoUpdate({ target: settings.key, set: { value: json, updatedAt: now } });
  }
}
