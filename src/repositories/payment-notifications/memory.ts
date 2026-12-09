import type { PermissionState } from '@/types/device';
import {
  NO_LISTENER_STATUS,
  type NotificationListenerStatus,
  type NotificationReaderConfig,
  type NotificationSample,
  type NotificationSignal,
} from '@/types/signals';

import type { PaymentNotificationsRepository } from './index';

/** The native listener keeps this many samples; the fake does the same. */
export const MAX_SAMPLES = 20;

/** Fake for tests, web and Expo Go. Tests set `state` and `listener` directly; `simulate` stands in for the listener. */
export class MemoryPaymentNotificationsRepository implements PaymentNotificationsRepository {
  /** How many times `openAccessSettings` ran. */
  opened = 0;
  /** The last config the app sent. */
  config: NotificationReaderConfig | null = null;
  private signals: NotificationSignal[] = [];
  private samples: NotificationSample[] = [];

  constructor(
    public state: PermissionState = 'unavailable',
    public listener: NotificationListenerStatus = NO_LISTENER_STATUS,
  ) {}

  async access(): Promise<PermissionState> {
    return this.state;
  }

  async openAccessSettings(): Promise<void> {
    this.opened += 1;
  }

  async status(): Promise<NotificationListenerStatus> {
    return { ...this.listener, lastPaymentByApp: { ...this.listener.lastPaymentByApp } };
  }

  async readSince(iso: string): Promise<NotificationSignal[]> {
    return this.signals
      .filter((s) => s.postedAt >= iso)
      .sort((a, b) => (a.postedAt < b.postedAt ? -1 : a.postedAt > b.postedAt ? 1 : 0))
      .map((s) => ({ ...s }));
  }

  async configure(config: NotificationReaderConfig): Promise<void> {
    this.config = { ...config, apps: [...config.apps] };
    if (!config.samples) this.samples = [];
  }

  async listSamples(): Promise<NotificationSample[]> {
    return this.samples.map((s) => ({ ...s }));
  }

  async clearSamples(): Promise<void> {
    this.samples = [];
  }

  simulate(signal: NotificationSignal | null, sample: NotificationSample | null): void {
    if (sample) this.samples = [{ ...sample }, ...this.samples].slice(0, MAX_SAMPLES);
    if (signal === null) return;
    this.signals.push({ ...signal });
    const last = this.listener.lastPaymentAt;
    this.listener = {
      ...this.listener,
      lastPaymentAt: last === null || signal.postedAt > last ? signal.postedAt : last,
      lastPaymentByApp: { ...this.listener.lastPaymentByApp, [signal.app]: signal.postedAt },
    };
  }
}
