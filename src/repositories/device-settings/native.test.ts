import type { UpiAppId } from '@/types/settings';

import { NativeDeviceSettingsRepository, type DeviceSettingsModule } from './native';

function fakeModule(canDraw: () => Promise<boolean> = async () => true) {
  const calls: string[] = [];
  const module: DeviceSettingsModule = {
    openAppNotificationSettingsAsync: async (packageName) => void calls.push(`notifications:${packageName}`),
    openAppInfoAsync: async () => void calls.push('app-info'),
    openBatterySettingsAsync: async () => void calls.push('battery'),
    canDrawOverlaysAsync: canDraw,
    openOverlaySettingsAsync: async () => void calls.push('overlay'),
  };
  return { module, calls };
}

// SPEC.md section 10: UPI app identifiers. Each app's notification page opens by its Android package.
describe('NativeDeviceSettingsRepository.openAppNotificationSettings', () => {
  it.each<{ case: string; app: UpiAppId; expected: string }>([
    { case: 'GPay', app: 'gpay', expected: 'com.google.android.apps.nbu.paisa.user' },
    { case: 'PhonePe', app: 'phonepe', expected: 'com.phonepe.app' },
    { case: 'Paytm', app: 'paytm', expected: 'net.one97.paytm' },
    { case: 'CRED', app: 'cred', expected: 'com.dreamplug.androidapp' },
    { case: 'BHIM', app: 'bhim', expected: 'in.org.npci.upiapp' },
  ])('$case', async ({ app, expected }) => {
    const { module, calls } = fakeModule();
    await new NativeDeviceSettingsRepository(module).openAppNotificationSettings(app);
    expect(calls).toEqual([`notifications:${expected}`]);
  });
});

// The interface: overlay access is `granted` or `undetermined` on Android, never `denied`.
describe('NativeDeviceSettingsRepository.overlayAccess', () => {
  it.each<{ case: string; canDraw: () => Promise<boolean>; expected: string }>([
    { case: 'allowed', canDraw: async () => true, expected: 'granted' },
    { case: 'not allowed yet', canDraw: async () => false, expected: 'undetermined' },
    { case: 'the native call fails', canDraw: async () => Promise.reject(new Error('lost context')), expected: 'unavailable' },
  ])('$case', async ({ canDraw, expected }) => {
    const { module } = fakeModule(canDraw);
    await expect(new NativeDeviceSettingsRepository(module).overlayAccess()).resolves.toBe(expected);
  });
});

describe('NativeDeviceSettingsRepository openers', () => {
  it('is available and forwards each page', async () => {
    const { module, calls } = fakeModule();
    const repo = new NativeDeviceSettingsRepository(module);
    expect(repo.available()).toBe(true);
    await repo.openAppInfo();
    await repo.openBatterySettings();
    await repo.openOverlaySettings();
    expect(calls).toEqual(['app-info', 'battery', 'overlay']);
  });
});
