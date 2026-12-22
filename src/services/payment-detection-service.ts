// Payment detection setup (SPEC.md F1 steps 4 to 7, section 8 Payment detection, section 10
// permissions). Asks for the SMS and card permissions, opens the Android pages bapp needs, keeps
// your answers about each UPI app's notifications and the notification samples (story 28), and
// builds the views for You're set and Settings > Payment detection.
import { NOTIFICATION_READING } from '@/lib/features';
import { MailboxNotConnectedError, MailMessageGoneError } from '@/repositories/mail';
import type { PermissionState } from '@/types/device';
import type { MailMessage } from '@/types/mail';
import type { CardAccess } from '@/types/payments';
import type { UpiAppId, UpiNotifAnswer } from '@/types/settings';
import type { NotificationSample } from '@/types/signals';

import { BANK_PROFILES } from './bank-profiles';
import { appRows, detectionView, type AppRowView, type DetectionView } from './detection-view';
import type { Repositories, ServiceDeps } from './index';
import { canDetectOnDevice } from './onboarding-steps';
import { UPI_APP_NAMES } from './payment-service';
import { setupSummary, type SetupRow } from './setup-summary';
import { configureListener, LISTENER_KEYS } from './signal-readers';
import { unreadableSampleText, unreadableView } from './unreadable-emails';
import { unsupportedSampleText, unsupportedView, type UnsupportedBankView } from './unsupported-banks';

type Repos = Pick<Repositories, 'paymentNotifications' | 'deviceSettings' | 'smsInbox' | 'walletCard' | 'files' | 'sharer' | 'mail'>;

/** Story 28: what sharing the samples did. `fileName` is null when there was nothing to share. */
export type SamplesShareResult = { count: number; shared: boolean; fileName: string | null };

const SAMPLES_MIME = 'text/plain';

/** SPEC.md section 8, Payment detection: the unreadable bank emails row. */
export type UnreadableEmailsView = { count: number; line: string };

export type { UnsupportedBankView } from './unsupported-banks';

/** Share sample for an unsupported bank: its newest alert's mailbox is gone or disconnected, or the email was deleted. */
export class SampleUnavailableError extends Error {
  constructor(bankName: string) {
    super(`That alert can't be read now. Share works again after the next alert from ${bankName}, or after you reconnect Gmail if it was disconnected.`);
    this.name = 'SampleUnavailableError';
  }
}

export class PaymentDetectionService {
  constructor(
    private readonly repos: Repos,
    private readonly deps: ServiceDeps,
  ) {
    // Background refresh when Settings or onboarding change what the listener reads. Every scan
    // sends the config again and reports a failure, so one lost here is not lost for long.
    deps.settings.subscribe((key) => {
      if (LISTENER_KEYS.includes(key)) void configureListener(repos.paymentNotifications, deps.settings).catch(() => undefined);
    });
  }

  /** READ_SMS (SPEC.md section 10). */
  smsPermission(): Promise<PermissionState> {
    return this.repos.smsInbox.permission();
  }

  /** Asks for READ_SMS. Turns the "Read bank SMS" setting on when granted, and leaves it as is otherwise. */
  async requestSmsPermission(): Promise<PermissionState> {
    const state = await this.repos.smsInbox.requestPermission();
    if (state === 'granted') await this.deps.settings.set('smsEnabled', true);
    return state;
  }

  /** Whether the wallet card can show on this phone (SPEC.md section 5, payments made outside bapp). */
  cardAccess(): Promise<CardAccess> {
    return this.repos.walletCard.access();
  }

  /** Asks for SMS receive permission, then opens "Display over other apps" if still needed. */
  requestCardAccess(): Promise<CardAccess> {
    return this.repos.walletCard.requestAccess();
  }

  /** The saved notification samples, newest first. Empty when sample capture is off. */
  notificationSamples(): Promise<NotificationSample[]> {
    return this.repos.paymentNotifications.listSamples();
  }

  /** Turns sample capture on or off. Off clears every saved sample. */
  async setNotificationSamples(on: boolean): Promise<void> {
    await this.deps.settings.set('notificationSamples', on);
    await configureListener(this.repos.paymentNotifications, this.deps.settings);
    if (!on) await this.repos.paymentNotifications.clearSamples();
  }

  /** Writes the samples to a text file and opens the share sheet (a download on web). */
  async shareNotificationSamples(): Promise<SamplesShareResult> {
    const samples = await this.repos.paymentNotifications.listSamples();
    if (samples.length === 0) return { count: 0, shared: false, fileName: null };
    const fileName = `bapp-notification-samples-${this.deps.clock.now().slice(0, 10)}.txt`;
    const text = samples
      .map((s) => `${s.postedAt} ${UPI_APP_NAMES[s.app]} (${s.parsed ? 'read as a payment' : 'skipped'})\n${s.title}\n${s.body}`)
      .join('\n\n');
    const uri = await this.repos.files.writeText(fileName, `${text}\n`);
    const shared = await this.repos.sharer.isAvailable();
    if (shared) await this.repos.sharer.shareFile(uri, SAMPLES_MIME, 'Notification samples');
    return { count: samples.length, shared, fileName };
  }

  /** "3 bank emails couldn't be read" (story 58), or null when none were. */
  async unreadableEmails(): Promise<UnreadableEmailsView | null> {
    return unreadableView(await this.deps.settings.get('unreadableEmails'));
  }

  /**
   * Story 59: writes the masked sample of each bank's newest unreadable alert to a text file and
   * opens the share sheet (a download on web). Only this tap sends it anywhere.
   */
  async shareUnreadableSample(): Promise<SamplesShareResult> {
    const store = await this.deps.settings.get('unreadableEmails');
    const text = unreadableSampleText(store, BANK_PROFILES);
    const view = unreadableView(store);
    if (text === null || view === null) return { count: 0, shared: false, fileName: null };
    const fileName = `bapp-bank-email-sample-${this.deps.clock.now().slice(0, 10)}.txt`;
    const uri = await this.repos.files.writeText(fileName, text);
    const shared = await this.repos.sharer.isAvailable();
    if (shared) await this.repos.sharer.shareFile(uri, SAMPLES_MIME, 'Bank email sample');
    return { count: view.count, shared, fileName };
  }

  /** "Found alerts from UCO Bank. Not supported yet", one row per bank (ticket 19). Reads no email. */
  async unsupportedBanks(): Promise<UnsupportedBankView[]> {
    return unsupportedView(await this.deps.settings.get('unsupportedBanks'), BANK_PROFILES);
  }

  /**
   * Share sample for a bank bapp cannot read yet: reads its newest alert now, the only time bapp
   * reads that bank's email, and shares it with every digit masked (a download on web). Nothing is
   * kept. Throws `SampleUnavailableError` when the email can no longer be read (its mailbox was
   * removed or disconnected, or the email was deleted); a later discovery brings a newer alert.
   * One read outside the fetch policy: it runs only on a tap.
   */
  async shareUnsupportedSample(key: string): Promise<SamplesShareResult> {
    const bank = (await this.deps.settings.get('unsupportedBanks'))[key];
    if (!bank || bank.count === 0) return { count: 0, shared: false, fileName: null };
    let message: MailMessage;
    try {
      ({ message } = await this.repos.mail.read(bank.latest.mailboxId, bank.latest.messageId));
    } catch (error) {
      if (error instanceof MailboxNotConnectedError || error instanceof MailMessageGoneError) throw new SampleUnavailableError(bank.name);
      throw error;
    }
    const fileName = `bapp-unsupported-bank-sample-${this.deps.clock.now().slice(0, 10)}.txt`;
    const uri = await this.repos.files.writeText(fileName, unsupportedSampleText(bank, message));
    const shared = await this.repos.sharer.isAvailable();
    if (shared) await this.repos.sharer.shareFile(uri, SAMPLES_MIME, 'Bank email sample');
    return { count: bank.count, shared, fileName };
  }

  /** True in the Android custom build, where onboarding steps 5 to 7 run. */
  async onDevice(): Promise<boolean> {
    return canDetectOnDevice(this.repos.deviceSettings.available(), await this.repos.paymentNotifications.access());
  }

  notificationAccess(): Promise<PermissionState> {
    return this.repos.paymentNotifications.access();
  }

  /** Opens Android's Notification access list. Call `syncNotificationAccess` on return. */
  openNotificationAccess(): Promise<void> {
    return this.repos.paymentNotifications.openAccessSettings();
  }

  /** Re-reads Notification access. Granted turns "Read payment notifications" on. */
  async syncNotificationAccess(): Promise<PermissionState> {
    const access = await this.repos.paymentNotifications.access();
    if (access === 'granted' && !(await this.deps.settings.get('notificationsEnabled'))) {
      await this.deps.settings.set('notificationsEnabled', true);
    }
    return access;
  }

  overlayAccess(): Promise<PermissionState> {
    return this.repos.deviceSettings.overlayAccess();
  }

  openOverlaySettings(): Promise<void> {
    return this.repos.deviceSettings.openOverlaySettings();
  }

  openAppNotificationSettings(app: UpiAppId): Promise<void> {
    return this.repos.deviceSettings.openAppNotificationSettings(app);
  }

  openAppInfo(): Promise<void> {
    return this.repos.deviceSettings.openAppInfo();
  }

  openBatterySettings(): Promise<void> {
    return this.repos.deviceSettings.openBatterySettings();
  }

  /** "Are <app> notifications on now?": saves at once. Yes fires the success haptic, Not yet the warning. */
  async answerApp(app: UpiAppId, answer: UpiNotifAnswer): Promise<void> {
    const answers = await this.deps.settings.get('upiNotifAnswers');
    await this.deps.settings.set('upiNotifAnswers', { ...answers, [app]: answer });
    await this.deps.haptics.notify(answer === 'on' ? 'success' : 'warning');
  }

  /** Onboarding step 6: rows for the apps picked in step 3 (not saved yet). */
  async appRows(apps: readonly UpiAppId[]): Promise<AppRowView[]> {
    const [onDevice, answers, status] = await Promise.all([this.onDevice(), this.deps.settings.get('upiNotifAnswers'), this.repos.paymentNotifications.status()]);
    return appRows(apps, answers, status.lastPaymentByApp, this.deps.clock.now(), onDevice);
  }

  /** Settings > Payment detection, for the saved UPI apps. */
  async detection(): Promise<DetectionView> {
    const [onDevice, access, status, overlay, apps, answers] = await Promise.all([
      this.onDevice(),
      this.repos.paymentNotifications.access(),
      this.repos.paymentNotifications.status(),
      this.repos.deviceSettings.overlayAccess(),
      this.deps.settings.get('upiApps'),
      this.deps.settings.get('upiNotifAnswers'),
    ]);
    return detectionView({ onDevice, reading: NOTIFICATION_READING, access, status, overlay, apps, answers, now: this.deps.clock.now() });
  }

  /** You're set, for the apps picked in step 3. `sms` is the READ_SMS permission from `smsPermission`. */
  async setupSummary(apps: readonly UpiAppId[], sms: PermissionState): Promise<SetupRow[]> {
    const [onDevice, notificationAccess, status, overlay, answers, smsEnabled, mailboxes] = await Promise.all([
      this.onDevice(),
      this.repos.paymentNotifications.access(),
      this.repos.paymentNotifications.status(),
      this.repos.deviceSettings.overlayAccess(),
      this.deps.settings.get('upiNotifAnswers'),
      this.deps.settings.get('smsEnabled'),
      this.repos.mail.listMailboxes(),
    ]);
    const gmail = mailboxes.some((m) => m.state === 'connected');
    return setupSummary({ onDevice, reading: NOTIFICATION_READING, notificationAccess, apps, answers, seen: status.lastPaymentByApp, sms, smsEnabled, overlay, gmail, now: this.deps.clock.now() });
  }
}
