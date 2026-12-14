import { senderMatches } from '@/lib/sender-match';
import type { PermissionState } from '@/types/device';
import {
  NO_LISTENER_STATUS,
  type GmailTriggerConfig,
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
  /** The last Gmail config the app sent (ticket 17). */
  gmailConfig: GmailTriggerConfig = { enabled: false, senderNames: [] };
  /** Plays the listener asking Android for a wake now. Tests wire it to the background jobs fake. */
  onGmailAsk: ((at: string) => void) | null = null;
  private gmailAskedAt: string | null = null;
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

  async configureGmail(config: GmailTriggerConfig): Promise<void> {
    this.gmailConfig = { enabled: config.enabled, senderNames: [...config.senderNames] };
  }

  async takeGmailRequest(): Promise<string | null> {
    const asked = this.gmailAskedAt;
    this.gmailAskedAt = null;
    return asked;
  }

  /**
   * Plays the Gmail app posting a notification whose sender name is `title`, as the native listener
   * sees it: while watching, a matching sender saves the time and asks for a wake. True when it asked.
   */
  postGmail(title: string | null, at: string): boolean {
    if (!this.gmailConfig.enabled || !senderMatches(title, this.gmailConfig.senderNames)) return false;
    this.gmailAskedAt = at;
    this.onGmailAsk?.(at);
    return true;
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
