import { requireOptionalNativeModule } from 'expo';
import * as Notifications from 'expo-notifications';
import { AndroidAudioContentType, AndroidAudioUsage, AndroidImportance } from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

import type { PermissionState } from '@/types/device';
import type { ReminderAnswer } from '@/types/subscriptions';

import { CANCELLED_ACTION, KEEP_ACTION, REMINDER_CATEGORY, reminderAnswer, reminderOf, TOMORROW_ACTION, unfiredIds, type ReminderData } from './answer';
import type { ReminderNotification, RemindersRepository } from './index';

/** Android channels. A channel's sound and importance are fixed once it exists, so an alarm has its own. */
const REMINDER_CHANNEL = 'subscription-reminders';
const ALARM_CHANNEL = 'subscription-alarms';

/** The expo-task-manager task that takes a button tapped while bapp is closed. */
const ANSWER_TASK = 'bapp-reminder-answer';

/** `modules/background-jobs` (Kotlin): when the phone last started, in epoch milliseconds. */
type BootTimeModule = { bootedAtAsync?(): Promise<number> };

const { PermissionStatus, SchedulableTriggerInputTypes } = Notifications;

const toState = (status: Notifications.PermissionStatus): PermissionState =>
  status === PermissionStatus.GRANTED ? 'granted' : status === PermissionStatus.DENIED ? 'denied' : 'undetermined';

let ready: Promise<void> | null = null;

/** The two channels and the three buttons, once per JS process. */
function setUpReminders(): Promise<void> {
  ready ??= (async () => {
    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL, { name: 'Subscription reminders', importance: AndroidImportance.HIGH });
    await Notifications.setNotificationChannelAsync(ALARM_CHANNEL, {
      name: 'Subscription alarms',
      description: 'The last reminder before a trial ends or a large charge.',
      importance: AndroidImportance.MAX,
      sound: 'default',
      audioAttributes: { usage: AndroidAudioUsage.ALARM, contentType: AndroidAudioContentType.SONIFICATION },
      vibrationPattern: [0, 600, 400, 600, 400, 600],
      enableVibrate: true,
    });
    await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY, [
      { identifier: KEEP_ACTION, buttonTitle: 'Keep it', options: { opensAppToForeground: false } },
      // Opens bapp: a UPI AutoPay plan has two steps to tick.
      { identifier: CANCELLED_ACTION, buttonTitle: 'I cancelled it', options: { opensAppToForeground: true } },
      { identifier: TOMORROW_ACTION, buttonTitle: 'Remind me tomorrow', options: { opensAppToForeground: false } },
    ]);
  })().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  return ready;
}

/**
 * Reminders with expo-notifications (ADR 0003). It keeps them in the phone's storage and sets them
 * again after a restart. An alarm uses `setAlarmClock`, and falls back to a normal reminder without
 * "Alarms & reminders".
 */
export class NativeRemindersRepository implements RemindersRepository {
  /** Taps already answered: the tap that opened bapp may come both as the last response and as an event. */
  private readonly handled = new Set<string>();

  constructor(private readonly boot: BootTimeModule | null) {}

  async permission(): Promise<PermissionState> {
    return toState((await Notifications.getPermissionsAsync()).status);
  }

  async requestPermission(): Promise<PermissionState> {
    // Android 13 shows the prompt only once a channel exists.
    await setUpReminders();
    return toState((await Notifications.requestPermissionsAsync()).status);
  }

  async alarmPermission(): Promise<PermissionState> {
    return toState((await Notifications.getExactAlarmPermissionsAsync()).status);
  }

  async requestAlarmPermission(): Promise<PermissionState> {
    return toState((await Notifications.requestExactAlarmPermissionsAsync()).status);
  }

  async replace(subscriptionId: string, planned: ReminderNotification[]): Promise<void> {
    await setUpReminders();
    const keep = new Set(planned.map((p) => p.id));
    for (const id of await this.scheduledIds(subscriptionId)) if (!keep.has(id)) await Notifications.cancelScheduledNotificationAsync(id);
    for (const p of planned) {
      const data: ReminderData = { kind: REMINDER_CATEGORY, subscriptionId, chargeOn: p.chargeOn };
      // The same id replaces the reminder already scheduled.
      await Notifications.scheduleNotificationAsync({
        identifier: p.id,
        content: {
          title: p.title,
          body: p.body,
          categoryIdentifier: REMINDER_CATEGORY,
          data,
          // An alarm stays until you answer or open it.
          ...(p.alarm ? { sticky: true, autoDismiss: false, sound: 'default' } : null),
        },
        trigger: { type: SchedulableTriggerInputTypes.DATE, date: new Date(p.at), channelId: p.alarm ? ALARM_CHANNEL : REMINDER_CHANNEL, delivery: p.alarm ? 'alarmClock' : 'bestEffort' },
      });
    }
  }

  async cancel(subscriptionId: string): Promise<void> {
    for (const id of await this.scheduledIds(subscriptionId)) await Notifications.cancelScheduledNotificationAsync(id);
    await this.dismiss(subscriptionId);
  }

  async dismiss(subscriptionId: string): Promise<void> {
    for (const { request } of await Notifications.getPresentedNotificationsAsync()) {
      if (reminderOf(request.content.data)?.subscriptionId === subscriptionId) await Notifications.dismissNotificationAsync(request.identifier);
    }
  }

  async unfired(reminders: { id: string; at: string }[]): Promise<string[]> {
    if (reminders.length === 0) return [];
    const [scheduled, showing, bootedAt] = await Promise.all([
      Notifications.getAllScheduledNotificationsAsync(),
      Notifications.getPresentedNotificationsAsync(),
      this.boot?.bootedAtAsync?.() ?? null,
    ]);
    return unfiredIds(reminders, {
      scheduled: scheduled.map((r) => r.identifier),
      showing: showing.map((n) => n.request.identifier),
      bootedAt: bootedAt === null ? null : new Date(bootedAt).toISOString(),
    });
  }

  onAnswer(listener: (answer: ReminderAnswer) => void): () => void {
    const handle = (response: Notifications.NotificationResponse) => {
      const { request, date } = response.notification;
      const answer = reminderAnswer(response.actionIdentifier, request.content.data);
      const key = `${request.identifier}:${response.actionIdentifier}:${date}`;
      if (!answer || this.handled.has(key)) return;
      this.handled.add(key);
      Notifications.clearLastNotificationResponse();
      void Notifications.dismissNotificationAsync(request.identifier);
      listener(answer);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    const last = Notifications.getLastNotificationResponse();
    if (last) handle(last);
    return () => subscription.remove();
  }

  onBackgroundAnswer(handler: (answer: ReminderAnswer) => Promise<void>): void {
    TaskManager.defineTask<Notifications.NotificationTaskPayload>(ANSWER_TASK, async ({ data }) => {
      if (!data || !('actionIdentifier' in data)) return;
      const { request } = data.notification;
      const answer = reminderAnswer(data.actionIdentifier, request.content.data);
      if (!answer) return;
      await Notifications.dismissNotificationAsync(request.identifier);
      await handler(answer);
    });
    // A failure leaves the buttons working once bapp opens (`onAnswer`).
    Notifications.registerTaskAsync(ANSWER_TASK).catch(() => undefined);
  }

  private async scheduledIds(subscriptionId: string): Promise<string[]> {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    return scheduled.filter((r) => reminderOf(r.content.data)?.subscriptionId === subscriptionId).map((r) => r.identifier);
  }
}

/** The boot time, or null in a build without the module. */
export function bootTimeModule(): BootTimeModule | null {
  return requireOptionalNativeModule<BootTimeModule>('BappBackgroundJobs');
}
