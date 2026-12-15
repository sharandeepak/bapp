import type { PermissionState } from '@/types/device';
import type { GmailTriggerConfig, NotificationListenerStatus, NotificationReaderConfig, NotificationSample, NotificationSignal } from '@/types/signals';

/**
 * Reads payment notifications from UPI apps (.scratch/payment-signals/spec.md). Same shape as the
 * SMS inbox repository. Real in the Android custom build (`modules/sms-inbox`), a fake elsewhere.
 * The native listener parses each notification on the phone and keeps only the parsed fields in a
 * small device-only queue; `readSince` reads that queue.
 */
export interface PaymentNotificationsRepository {
  /** Notification access: `granted`, `undetermined` (not turned on) or `unavailable` (web, iOS, Expo Go). Never `denied`. */
  access(): Promise<PermissionState>;
  /** Opens Android's Notification access page. The app re-checks `access` on return. */
  openAccessSettings(): Promise<void>;
  /** Listener connection and last payment seen, overall and per app. */
  status(): Promise<NotificationListenerStatus>;
  /** Payment notifications posted at or after `iso`, oldest first. An updated notification is one signal. */
  readSince(iso: string): Promise<NotificationSignal[]>;
  /** Tells the listener which apps to read, whether to read at all, and whether to keep samples. Turning samples off clears them. */
  configure(config: NotificationReaderConfig): Promise<void>;
  /** Story 28: the last 20 notifications from the selected apps, digits masked, newest first. */
  listSamples(): Promise<NotificationSample[]>;
  clearSamples(): Promise<void>;
  /**
   * Ticket 17, faster email detection: tells the listener whether to watch the Gmail app and which
   * sender names to match. A Gmail notification whose sender name matches asks Android for a
   * background wake at once and saves the time it asked; nothing of the notification is kept.
   */
  configureGmail(config: GmailTriggerConfig): Promise<void>;
  /**
   * Ticket 17: when the listener last asked for a fetch, if it asked since the last call, or null.
   * Clears it. The newest, not the earliest: a fetch that started after it served every earlier one.
   */
  takeGmailRequest(): Promise<string | null>;
  /**
   * Fake readers only (web, Expo Go): the "Simulate UPI notification" dev panel pushes a parsed
   * notification here, with its masked sample when samples are on. `signal` is null for one the
   * parser skipped: only its sample is kept, as the listener does.
   */
  simulate?(signal: NotificationSignal | null, sample: NotificationSample | null): void;
}
