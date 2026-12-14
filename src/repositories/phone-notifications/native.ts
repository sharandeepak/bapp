import { Platform } from 'expo-modules-core';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';

import type { AccountKey } from '@/types/accounts';
import type { PermissionState } from '@/types/device';

import { ACCOUNT_QUESTION_CATEGORY, accountQuestionId, answerFromTap, IGNORE_ACTION, TRACK_ACTION, type AccountQuestionData } from './answer';
import type { AccountAnswer, NotificationText, PhoneNotificationsRepository } from './index';

/** Android channel for the new-account question. Android 13 shows the permission prompt only once a channel exists. */
const CHANNEL = 'new-accounts';

const toState = (status: Notifications.PermissionStatus): PermissionState =>
  status === Notifications.PermissionStatus.GRANTED ? 'granted' : status === Notifications.PermissionStatus.DENIED ? 'denied' : 'undetermined';

/**
 * Posts with expo-notifications (SPEC.md section 10, `POST_NOTIFICATIONS`). Both buttons open bapp,
 * so the answer reaches the app even when it was closed; it arrives on `onAccountAnswer`.
 */
export class NativePhoneNotificationsRepository implements PhoneNotificationsRepository {
  private ready: Promise<void> | null = null;
  /** Taps already answered: the tap that opened bapp may come both as the last response and as an event. */
  private readonly handled = new Set<string>();

  async permission(): Promise<PermissionState> {
    return toState((await Notifications.getPermissionsAsync()).status);
  }

  async requestPermission(): Promise<PermissionState> {
    await this.setUp();
    return toState((await Notifications.requestPermissionsAsync()).status);
  }

  async postAccountQuestion(account: AccountKey, text: NotificationText): Promise<void> {
    await this.setUp();
    const data: AccountQuestionData = { kind: ACCOUNT_QUESTION_CATEGORY, bankId: account.bankId, last4: account.last4 };
    await Notifications.scheduleNotificationAsync({
      identifier: accountQuestionId(account),
      content: { title: text.title, body: text.body, categoryIdentifier: ACCOUNT_QUESTION_CATEGORY, data },
      trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
    });
  }

  async dismissAccountQuestion(account: AccountKey): Promise<void> {
    await Notifications.dismissNotificationAsync(accountQuestionId(account));
  }

  onAccountAnswer(listener: (answer: AccountAnswer) => void): () => void {
    const handle = (response: Notifications.NotificationResponse) => {
      const { request, date } = response.notification;
      const answer = answerFromTap(response.actionIdentifier, request.content.data);
      const key = `${request.identifier}:${response.actionIdentifier}:${date}`;
      if (!answer || this.handled.has(key)) return;
      this.handled.add(key);
      Notifications.clearLastNotificationResponse();
      listener(answer);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    const last = Notifications.getLastNotificationResponse();
    if (last) handle(last);
    return () => subscription.remove();
  }

  /** The channel, the Track and Ignore buttons, and showing the question while bapp is open. Once. */
  private setUp(): Promise<void> {
    this.ready ??= (async () => {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
      });
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'New accounts', importance: AndroidImportance.DEFAULT });
      }
      await Notifications.setNotificationCategoryAsync(ACCOUNT_QUESTION_CATEGORY, [
        { identifier: TRACK_ACTION, buttonTitle: 'Track', options: { opensAppToForeground: true } },
        { identifier: IGNORE_ACTION, buttonTitle: 'Ignore', options: { opensAppToForeground: true } },
      ]);
    })().catch((error: unknown) => {
      this.ready = null;
      throw error;
    });
    return this.ready;
  }
}
