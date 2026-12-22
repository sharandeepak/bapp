/**
 * Reading other apps' notifications (Android's Notification access): UPI app payment notifications
 * and the Gmail notification that woke an email fetch. Off since 22 Dec 2026 (SPEC.md D25): bank
 * SMS and scheduled Gmail fetches find payments instead. The code stays, unused.
 *
 * To turn it back on, set this to true, and in `modules/sms-inbox/android/src/main` set
 * `android:enabled="true"` on `PaymentNotificationListener` in `AndroidManifest.xml` and
 * `NOTIFICATION_READING = true` in `PaymentNotificationsModule.kt`. Then make a new build.
 * Notifications bapp posts itself (`src/repositories/phone-notifications`) do not depend on this.
 */
export const NOTIFICATION_READING: boolean = false;
