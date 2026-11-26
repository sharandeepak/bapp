import type { SettingsRepository } from '@/repositories/settings';
import type { SettingKey, Settings } from '@/types/settings';

import type { Clock } from './clock';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  haptics: true,
  upiApps: [],
  preferredUpiApp: null,
  onboardedAt: null,
  lastCycleKey: null,
  smsEnabled: false,
  lastSmsScanAt: null,
};

export class SettingsService {
  constructor(
    private readonly repo: SettingsRepository,
    private readonly clock: Clock,
  ) {}

  /** Stored value, or the default when the key was never saved. */
  async get<K extends SettingKey>(key: K): Promise<Settings[K]> {
    const stored = await this.repo.get(key);
    return stored ?? DEFAULT_SETTINGS[key];
  }

  async set<K extends SettingKey>(key: K, value: Settings[K]): Promise<void> {
    await this.repo.set(key, value, this.clock.now());
  }

  async isOnboarded(): Promise<boolean> {
    return (await this.get('onboardedAt')) !== null;
  }
}
