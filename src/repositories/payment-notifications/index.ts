import type { PermissionState } from '@/types/device';
import type { NotificationListenerStatus, NotificationReaderConfig, NotificationSample, NotificationSignal } from '@/types/signals';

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
   * Fake readers only (web, Expo Go): the "Simulate UPI notification" dev panel pushes a parsed
   * notification here, with its masked sample when samples are on. `signal` is null for one the
   * parser skipped: only its sample is kept, as the listener does.
   */
  simulate?(signal: NotificationSignal | null, sample: NotificationSample | null): void;
}
