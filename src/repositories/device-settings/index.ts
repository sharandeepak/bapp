import type { PermissionState } from '@/types/device';
import type { UpiAppId } from '@/types/settings';

/** Opens Android system pages for payment detection setup. Each opener resolves once the page is asked to open. */
export interface DeviceSettingsRepository {
  /** False on web, iOS and Expo Go: every opener does nothing there. */
  available(): boolean;
  /** That UPI app's notification settings (`ACTION_APP_NOTIFICATION_SETTINGS`), or its App info page as a fallback. */
  openAppNotificationSettings(app: UpiAppId): Promise<void>;
  /** bapp's own App info page, for "Allow restricted settings". */
  openAppInfo(): Promise<void>;
  /** The battery optimisation list, so Android stops pausing the listener. */
  openBatterySettings(): Promise<void>;
  /** "Display over other apps" for the wallet card. `unavailable` off Android. Never `denied`. */
  overlayAccess(): Promise<PermissionState>;
  openOverlaySettings(): Promise<void>;
}
