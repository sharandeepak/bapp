import type { DeviceSettingsRepository } from './index';
import { MemoryDeviceSettingsRepository } from './memory';
import { nativeDeviceSettings } from './native';

/** The native openers in the Android custom build (`modules/sms-inbox`); a fake elsewhere (web, iOS, Expo Go). */
export function createDeviceSettingsRepository(): DeviceSettingsRepository {
  return nativeDeviceSettings() ?? new MemoryDeviceSettingsRepository();
}
