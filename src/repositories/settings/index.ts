import type { SettingKey, Settings } from '@/types/settings';

/** Storage for app settings. Services depend on this interface, never on an implementation. */
export interface SettingsRepository {
  /** Returns the stored value, or `null` when the key was never saved. */
  get<K extends SettingKey>(key: K): Promise<Settings[K] | null>;
  set<K extends SettingKey>(key: K, value: Settings[K], now: string): Promise<void>;
}
