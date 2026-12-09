import type { PermissionState } from '@/types/device';
import type { UpiAppId } from '@/types/settings';

import type { DeviceSettingsRepository } from './index';

/** Fake for tests, web and Expo Go. `opened` records each page asked for, in order. */
export class MemoryDeviceSettingsRepository implements DeviceSettingsRepository {
  readonly opened: string[] = [];

  constructor(public overlay: PermissionState = 'unavailable') {}

  available(): boolean {
    return this.overlay !== 'unavailable';
  }

  async openAppNotificationSettings(app: UpiAppId): Promise<void> {
    this.opened.push(`app-notifications:${app}`);
  }

  async openAppInfo(): Promise<void> {
    this.opened.push('app-info');
  }

  async openBatterySettings(): Promise<void> {
    this.opened.push('battery');
  }

  async overlayAccess(): Promise<PermissionState> {
    return this.overlay;
  }

  async openOverlaySettings(): Promise<void> {
    this.opened.push('overlay');
  }
}
