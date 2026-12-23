// Setting keys and value types from SPEC.md section 3.
import type { BackgroundFetchState, DayUnits, MailFetchState, QueuedEmailSignal } from './fetch';
import type { SavingsGoal } from './goal';
import type { Paise } from './ledger';
import type { UnreadableEmails, UnsupportedBanks } from './mail';
import type { ReminderOffset } from './subscriptions';

export type ThemePreference = 'system' | 'light' | 'dark';

export type UpiAppId = 'gpay' | 'phonepe' | 'paytm' | 'cred' | 'bhim';
export const UPI_APP_IDS: readonly UpiAppId[] = ['gpay', 'phonepe', 'paytm', 'cred', 'bhim'];

/** design/README.md: Settings "Wallet cards" style. */
export type TileStyle = 'soft' | 'vivid' | 'plain';

/** Which camera Scan opens with. Front helps when the back camera is covered. Device only. */
export type ScanCamera = 'back' | 'front';

export type Settings = {
  theme: ThemePreference;
  tileStyle: TileStyle;
  upiApps: UpiAppId[];
  preferredUpiApp: UpiAppId | null;
  onboardedAt: string | null;
  lastCycleKey: string | null;
  smsEnabled: boolean;
  lastSmsScanAt: string | null;
  scanCamera: ScanCamera;
  /** .scratch/payment-signals/spec.md: read payment notifications from the selected UPI apps. */
  notificationsEnabled: boolean;
  /**
   * Onboarding step 6 and Settings > Payment detection: your answer to "Are <app> notifications on
   * now?". bapp cannot read another app's notification settings, so it keeps your word.
   */
  upiNotifAnswers: Partial<Record<UpiAppId, UpiNotifAnswer>>;
  /** Keep the last 20 UPI notifications, digits masked, so the parser can be tuned. */
  notificationSamples: boolean;
  /**
   * .scratch/bank-email/spec.md, data: each mailbox's fetch state and the device's units today, for
   * the fetch policy. Device only.
   */
  mailFetch: MailFetchState;
  /** Units the 30-day read (past-mail.ts) spent on its last local day. Its allowance is apart from `mailFetch`'s. Device only. */
  pastMailUnits: DayUnits | null;
  /**
   * SPEC.md section 5, bank email: unreadable alerts per bank, with one masked sample each, for
   * "3 bank emails couldn't be read" and Share sample. Device only.
   */
  unreadableEmails: UnreadableEmails;
  /**
   * .scratch/bank-email/spec.md, finding banks with unknown senders: alerts from banks bapp cannot
   * read yet, counted from their senders, for "Found alerts from UCO Bank. Not supported yet".
   * Device only.
   */
  unsupportedBanks: UnsupportedBanks;
  /** SPEC.md section 5, tracked accounts: you picked the accounts to track. Until then every account counts. */
  trackedAccountsPicked: boolean;
  /**
   * SPEC.md section 5, new account found: accounts (`bank:last4`) bapp already tried to ask about
   * with a phone notification, so each is asked once. Device only.
   */
  accountsAsked: string[];
  /**
   * Ticket 15: bank email debits a fetch queued for the next scan. Kept here because a background
   * fetch runs in a JS process that ends before the scan. Device only.
   */
  emailQueue: QueuedEmailSignal[];
  /** Ticket 15: the follow-ups, paced waits and scheduled time the background wakes run. Device only. */
  backgroundFetch: BackgroundFetchState;
  /**
   * Ticket 17, "Faster email detection": the notification listener also watches the Gmail app and
   * asks for a fetch when a notification's sender name is a supported bank. Off until you turn it on.
   */
  emailFaster: boolean;
  /** What the money set free each month is for. Null when there is none. Device only until sync. */
  savingsGoal: SavingsGoal | null;
  /** Home's Finish setup card was closed for good. */
  setupHidden: boolean;
  /** Reminders a new subscription starts with. */
  subscriptionReminders: ReminderOffset[];
  /** The last reminder before a charge of this much or more rings as an alarm. */
  alarmThreshold: Paise;
  /** Calendar backup: each planned charge is an event in `calendarId`. */
  calendarBackup: boolean;
  /** Device only: a calendar id means nothing on another phone. */
  calendarId: string | null;
  /** The calendar question was asked after your first subscription, so it is asked once. */
  calendarAsked: boolean;
  /** Android's "Alarms & reminders" page was opened for your first alarm-level subscription. Device only. */
  alarmsAsked: boolean;
};

export type UpiNotifAnswer = 'on' | 'off';

export type SettingKey = keyof Settings;
