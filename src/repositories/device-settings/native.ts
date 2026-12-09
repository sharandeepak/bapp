import { requireOptionalNativeModule } from 'expo';

import type { PermissionState } from '@/types/device';
import type { UpiAppId } from '@/types/settings';

import { UPI_APP_TARGETS } from '../upi-apps/apps';
import type { DeviceSettingsRepository } from './index';

/** `DeviceSettingsModule.kt` in `modules/sms-inbox`. Present only in the Android custom build. */
export type DeviceSettingsModule = {
  openAppNotificationSettingsAsync(packageName: string): Promise<void>;
  openAppInfoAsync(): Promise<void>;
  openBatterySettingsAsync(): Promise<void>;
  canDrawOverlaysAsync(): Promise<boolean>;
  openOverlaySettingsAsync(): Promise<void>;
};

const native = requireOptionalNativeModule<DeviceSettingsModule>('DeviceSettings');

/** Opens Android system pages. Each call resolves once the page is asked to open. */
export class NativeDeviceSettingsRepository implements DeviceSettingsRepository {
  constructor(private readonly module: DeviceSettingsModule) {}

  available(): boolean {
    return true;
  }

  openAppNotificationSettings(app: UpiAppId): Promise<void> {
    return this.module.openAppNotificationSettingsAsync(UPI_APP_TARGETS[app].packageName);
  }

  openAppInfo(): Promise<void> {
    return this.module.openAppInfoAsync();
  }

  openBatterySettings(): Promise<void> {
    return this.module.openBatterySettingsAsync();
  }

  overlayAccess(): Promise<PermissionState> {
    return this.module.canDrawOverlaysAsync().then(
      (allowed): PermissionState => (allowed ? 'granted' : 'undetermined'),
      (): PermissionState => 'unavailable',
    );
  }

  openOverlaySettings(): Promise<void> {
    return this.module.openOverlaySettingsAsync();
  }
}

/** The native openers, or null outside the Android custom build. */
export function nativeDeviceSettings(): NativeDeviceSettingsRepository | null {
  return native ? new NativeDeviceSettingsRepository(native) : null;
}
