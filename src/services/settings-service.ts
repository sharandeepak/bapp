import type { SettingsRepository } from '@/repositories/settings';
import type { SettingKey, Settings } from '@/types/settings';

import type { Clock } from './clock';
import { EMPTY_BACKGROUND_STATE, EMPTY_FETCH_STATE } from './fetch-policy';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  tileStyle: 'soft',
  upiApps: [],
  preferredUpiApp: null,
  onboardedAt: null,
  lastCycleKey: null,
  smsEnabled: false,
  lastSmsScanAt: null,
  scanCamera: 'back',
  notificationsEnabled: false,
  upiNotifAnswers: {},
  notificationSamples: false,
  mailFetch: EMPTY_FETCH_STATE,
  pastMailUnits: null,
  unreadableEmails: {},
  unsupportedBanks: {},
  trackedAccountsPicked: false,
  accountsAsked: [],
  emailQueue: [],
  backgroundFetch: EMPTY_BACKGROUND_STATE,
  emailFaster: false,
  savingsGoal: null,
  setupHidden: false,
  subscriptionReminders: [
    { daysBefore: 3, time: '09:00' },
    { daysBefore: 1, time: '20:00' },
  ],
  alarmThreshold: 50000,
  calendarBackup: false,
  calendarId: null,
  calendarAsked: false,
  alarmsAsked: false,
};

type Listener = (key: SettingKey) => void;

export class SettingsService {
  private readonly listeners = new Set<Listener>();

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
    for (const listener of this.listeners) listener(key);
  }

  /** Calls `listener` with the key after every successful `set`. Returns the unsubscribe function. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async isOnboarded(): Promise<boolean> {
    return (await this.get('onboardedAt')) !== null;
  }
}
