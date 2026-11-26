import type { SettingKey, Settings } from '@/types/settings';

import type { SettingsRepository } from './index';

/** In-memory settings for unit tests. */
export class MemorySettingsRepository implements SettingsRepository {
  private readonly values = new Map<SettingKey, unknown>();

  async get<K extends SettingKey>(key: K): Promise<Settings[K] | null> {
    return this.values.has(key) ? (this.values.get(key) as Settings[K]) : null;
  }

  async set<K extends SettingKey>(key: K, value: Settings[K], _now: string): Promise<void> {
    this.values.set(key, value);
  }
}
