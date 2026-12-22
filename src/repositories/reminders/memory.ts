import type { PermissionState } from '@/types/device';
import type { ReminderAnswer } from '@/types/subscriptions';

import type { ReminderNotification, RemindersRepository } from './index';

/**
 * Reminders for tests, and for web, where there are none (`unavailable`). Holds what Android would
 * hold in `scheduled`; a test fires none, and says which never showed with `lost`.
 */
export class MemoryRemindersRepository implements RemindersRepository {
  /** Scheduled reminders by subscription. */
  readonly scheduled = new Map<string, ReminderNotification[]>();
  /** Reminder ids whose time passed while the phone was off. */
  readonly lost = new Set<string>();
  /** How many times `replace` ran, so a test can see that a wake with nothing new schedules nothing. */
  replaced = 0;
  /** Subscriptions whose showing reminders were removed, in order. */
  readonly dismissed: string[] = [];
  /** How many times each prompt was shown. */
  readonly requests = { notifications: 0, alarms: 0 };
  private readonly listeners = new Set<(answer: ReminderAnswer) => void>();

  constructor(
    public state: PermissionState = 'undetermined',
    public alarmState: PermissionState = 'denied',
    /** What each request is answered with. */
    public onRequest: { notifications: PermissionState; alarms: PermissionState } = { notifications: 'granted', alarms: 'granted' },
  ) {}

  async permission(): Promise<PermissionState> {
    return this.state;
  }

  async requestPermission(): Promise<PermissionState> {
    if (this.state !== 'undetermined') return this.state;
    this.requests.notifications += 1;
    this.state = this.onRequest.notifications;
    return this.state;
  }

  async alarmPermission(): Promise<PermissionState> {
    return this.alarmState;
  }

  async requestAlarmPermission(): Promise<PermissionState> {
    if (this.alarmState === 'granted' || this.alarmState === 'unavailable') return this.alarmState;
    this.requests.alarms += 1;
    this.alarmState = this.onRequest.alarms;
    return this.alarmState;
  }

  async replace(subscriptionId: string, planned: ReminderNotification[]): Promise<void> {
    this.replaced += 1;
    if (planned.length === 0) this.scheduled.delete(subscriptionId);
    else this.scheduled.set(subscriptionId, planned.map((p) => ({ ...p })));
  }

  async cancel(subscriptionId: string): Promise<void> {
    this.scheduled.delete(subscriptionId);
    this.dismissed.push(subscriptionId);
  }

  async dismiss(subscriptionId: string): Promise<void> {
    this.dismissed.push(subscriptionId);
  }

  async unfired(reminders: { id: string; at: string }[]): Promise<string[]> {
    return reminders.filter((r) => this.lost.has(r.id)).map((r) => r.id);
  }

  onAnswer(listener: (answer: ReminderAnswer) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onBackgroundAnswer(_handler: (answer: ReminderAnswer) => Promise<void>): void {
    // Tests answer through `tap`; web has no reminders.
  }

  /** Stands in for a tap on a reminder. */
  tap(answer: ReminderAnswer): void {
    for (const listener of this.listeners) listener(answer);
  }
}
