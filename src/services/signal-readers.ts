// SPEC.md section 5, when it runs: the scan reads every signal source through one reader shape.
// A new source is a new reader in `signalReaders`.
import type { PaymentNotificationsRepository } from '@/repositories/payment-notifications';
import type { SettingKey } from '@/types/settings';
import type { NotificationSignal, ReadSignal, SignalSource } from '@/types/signals';
import { NO_ORIGIN, type InboxSms } from '@/types/payments';

import type { Repositories } from './index';
import type { EmailSignalQueue } from './mail-sync';
import { UPI_APP_NAMES } from './payment-service';
import type { SettingsService } from './settings-service';
import { parseBankSms, parseSmsAccount } from './sms-parse';

export type SignalReader = {
  readonly source: SignalSource;
  /** Sends the source any setup it needs, then says whether it is on and permitted. Runs on every scan. */
  prepare(): Promise<boolean>;
  /** Parsed debits received at or after `from`. */
  readSince(from: string): Promise<ReadSignal[]>;
};

/** Settings the notification listener needs. A change re-sends its config. */
export const LISTENER_KEYS: readonly SettingKey[] = ['notificationsEnabled', 'upiApps', 'notificationSamples'];

/** Tells the listener which UPI apps to read, whether to read, and whether to keep samples. */
export async function configureListener(notifications: PaymentNotificationsRepository, settings: SettingsService): Promise<void> {
  const [enabled, apps, samples] = await Promise.all([settings.get('notificationsEnabled'), settings.get('upiApps'), settings.get('notificationSamples')]);
  await notifications.configure({ enabled, apps, samples });
}

/** Every source the scan reads, in reading order. */
export function signalReaders(repos: Pick<Repositories, 'smsInbox' | 'paymentNotifications'>, settings: SettingsService, emailQueue: EmailSignalQueue): SignalReader[] {
  return [smsReader(repos, settings), notificationReader(repos, settings), emailReader(emailQueue)];
}

/** Bank SMS: read when "Read bank SMS" is on and READ_SMS is granted. */
function smsReader({ smsInbox }: Pick<Repositories, 'smsInbox'>, settings: SettingsService): SignalReader {
  return {
    source: 'sms',
    async prepare() {
      if (!(await settings.get('smsEnabled'))) return false;
      return (await smsInbox.permission()) === 'granted';
    },
    async readSince(from) {
      return smsSignals(await smsInbox.readSince(from));
    },
  };
}

/**
 * UPI app notifications: read when "Read payment notifications" is on and Notification access is
 * granted. Every scan sends the listener its config again, so one lost on a settings change is not lost for long.
 */
function notificationReader({ paymentNotifications }: Pick<Repositories, 'paymentNotifications'>, settings: SettingsService): SignalReader {
  return {
    source: 'notification',
    async prepare() {
      await configureListener(paymentNotifications, settings);
      if (!(await settings.get('notificationsEnabled'))) return false;
      return (await paymentNotifications.access()) === 'granted';
    },
    async readSince(from) {
      return notificationSignals(await paymentNotifications.readSince(from));
    },
  };
}

/**
 * Bank email (SPEC.md section 5): debits a fetch queued. On while any wait. Reads those queued since
 * the scan cursor, not by signal time: a fetch can find a payment made hours ago.
 */
function emailReader(queue: EmailSignalQueue): SignalReader {
  return {
    source: 'email',
    async prepare() {
      return queue.any();
    },
    async readSince(from) {
      return queue.since(from);
    },
  };
}

/** Debit SMS from the inbox, parsed. Other messages are dropped here and never stored. */
export function smsSignals(inbox: InboxSms[]): ReadSignal[] {
  return inbox.flatMap((message) => {
    const parsed = parseBankSms(message.sender, message.body, message.receivedAt);
    return parsed ? [{ ...parsed, ...NO_ORIGIN, ...parseSmsAccount(message.sender, message.body), id: message.id, receivedAt: message.receivedAt, sender: message.sender.trim(), source: 'sms' as const, app: null }] : [];
  });
}

/** Notifications the listener already parsed. The sender is the app's name, for To review. */
function notificationSignals(list: NotificationSignal[]): ReadSignal[] {
  return list.map((n) => ({
    id: n.id,
    receivedAt: n.postedAt,
    amount: n.amount,
    payeeUpiId: n.payeeUpiId,
    payeeName: n.payeeName,
    upiRef: n.upiRef,
    sender: UPI_APP_NAMES[n.app],
    source: 'notification' as const,
    app: n.app,
    ...NO_ORIGIN,
  }));
}
