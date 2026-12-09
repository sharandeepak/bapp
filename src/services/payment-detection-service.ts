// Payment detection setup (SPEC.md F1 steps 4 to 8, section 8 Payment detection, section 10
// Notification access). Opens the Android pages bapp needs, keeps your answers about each UPI
// app's notifications, and builds the views for You're set and Settings > Payment detection.
import type { PermissionState } from '@/types/device';
import type { UpiAppId, UpiNotifAnswer } from '@/types/settings';

import { appRows, detectionView, type AppRowView, type DetectionView } from './detection-view';
import type { Repositories, ServiceDeps } from './index';
import { canDetectOnDevice } from './onboarding-steps';
import { setupSummary, type SetupRow } from './setup-summary';

type Repos = Pick<Repositories, 'paymentNotifications' | 'deviceSettings'>;

export class PaymentDetectionService {
  constructor(
    private readonly repos: Repos,
    private readonly deps: ServiceDeps,
  ) {}

  /** True in the Android custom build, where onboarding steps 5 to 8 run. */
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
    return detectionView({ onDevice, access, status, overlay, apps, answers, now: this.deps.clock.now() });
  }

  /** You're set, for the apps picked in step 3. `sms` is the READ_SMS permission from SmsService. */
  async setupSummary(apps: readonly UpiAppId[], sms: PermissionState): Promise<SetupRow[]> {
    const [onDevice, notificationAccess, status, overlay, answers, smsEnabled] = await Promise.all([
      this.onDevice(),
      this.repos.paymentNotifications.access(),
      this.repos.paymentNotifications.status(),
      this.repos.deviceSettings.overlayAccess(),
      this.deps.settings.get('upiNotifAnswers'),
      this.deps.settings.get('smsEnabled'),
    ]);
    return setupSummary({ onDevice, notificationAccess, apps, answers, seen: status.lastPaymentByApp, sms, smsEnabled, overlay, now: this.deps.clock.now() });
  }
}
