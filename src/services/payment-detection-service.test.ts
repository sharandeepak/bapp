import type { MemoryDeviceSettingsRepository } from '@/repositories/device-settings/memory';
import type { MemoryHapticsRepository } from '@/repositories/haptics/memory';
import type { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { memoryRepositories } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { UpiAppId, UpiNotifAnswer } from '@/types/settings';

import { fixedClock } from './clock';
import { AppEvents } from './events';
import { HapticsService } from './haptics-service';
import { sequentialIds } from './ids';
import { PaymentDetectionService } from './payment-detection-service';
import { SettingsService } from './settings-service';

const NOW = '2026-12-09T12:00:00.000Z';

function setup({ access = 'unavailable', overlay = 'unavailable' }: { access?: PermissionState; overlay?: PermissionState } = {}) {
  const repos = memoryRepositories();
  const clock = fixedClock(NOW);
  const settings = new SettingsService(repos.settings, clock);
  const haptics = new HapticsService(repos.haptics, settings);
  const notifications = repos.paymentNotifications as MemoryPaymentNotificationsRepository;
  const device = repos.deviceSettings as MemoryDeviceSettingsRepository;
  notifications.state = access;
  device.overlay = overlay;
  const service = new PaymentDetectionService(repos, { clock, ids: sequentialIds(), settings, haptics, events: new AppEvents() });
  return { service, settings, notifications, device, fired: (repos.haptics as MemoryHapticsRepository).fired };
}

// SPEC.md F1: steps 5 to 8 only on Android.
describe('PaymentDetectionService.onDevice', () => {
  it.each<{ case: string; access: PermissionState; overlay: PermissionState; expected: boolean }>([
    { case: 'web', access: 'unavailable', overlay: 'unavailable', expected: false },
    { case: 'Android with the settings openers', access: 'unavailable', overlay: 'undetermined', expected: true },
    { case: 'Android with the notification listener only', access: 'undetermined', overlay: 'unavailable', expected: true },
  ])('$case', async ({ access, overlay, expected }) => {
    await expect(setup({ access, overlay }).service.onDevice()).resolves.toBe(expected);
  });
});

// SPEC.md F1 step 5: on return from Notification access, a granted access turns `notificationsEnabled` on.
describe('PaymentDetectionService.syncNotificationAccess', () => {
  it.each<{ case: string; access: PermissionState; expectedEnabled: boolean }>([
    { case: 'granted turns it on', access: 'granted', expectedEnabled: true },
    { case: 'still off leaves it off', access: 'undetermined', expectedEnabled: false },
    { case: 'web leaves it off', access: 'unavailable', expectedEnabled: false },
  ])('$case', async ({ access, expectedEnabled }) => {
    const { service, settings } = setup({ access });
    await expect(service.syncNotificationAccess()).resolves.toBe(access);
    await expect(settings.get('notificationsEnabled')).resolves.toBe(expectedEnabled);
  });
});

// SPEC.md F1 step 6: "Are <app> notifications on now?" saves at once. Yes: success haptic. Not yet: warning haptic.
describe('PaymentDetectionService.answerApp', () => {
  it.each<{ case: string; before: Partial<Record<UpiAppId, UpiNotifAnswer>>; app: UpiAppId; answer: UpiNotifAnswer; expected: Partial<Record<UpiAppId, UpiNotifAnswer>>; haptic: string }>([
    { case: 'first answer yes', before: {}, app: 'gpay', answer: 'on', expected: { gpay: 'on' }, haptic: 'notify:success' },
    { case: 'first answer not yet', before: {}, app: 'gpay', answer: 'off', expected: { gpay: 'off' }, haptic: 'notify:warning' },
    { case: 'keeps other apps', before: { phonepe: 'off' }, app: 'gpay', answer: 'on', expected: { phonepe: 'off', gpay: 'on' }, haptic: 'notify:success' },
    { case: 'replaces an earlier answer', before: { gpay: 'off' }, app: 'gpay', answer: 'on', expected: { gpay: 'on' }, haptic: 'notify:success' },
  ])('$case', async ({ before, app, answer, expected, haptic }) => {
    const { service, settings, fired } = setup();
    await settings.set('upiNotifAnswers', before);
    await service.answerApp(app, answer);
    await expect(settings.get('upiNotifAnswers')).resolves.toEqual(expected);
    expect(fired).toEqual([haptic]);
  });
});

describe('PaymentDetectionService openers', () => {
  it('opens each Android page through the device settings repository', async () => {
    const { service, device, notifications } = setup({ overlay: 'undetermined' });
    await service.openAppNotificationSettings('phonepe');
    await service.openAppInfo();
    await service.openBatterySettings();
    await service.openOverlaySettings();
    await service.openNotificationAccess();
    expect(device.opened).toEqual(['app-notifications:phonepe', 'app-info', 'battery', 'overlay']);
    expect(notifications.opened).toBe(1);
  });
});

// SPEC.md section 8, Settings > Payment detection: reads the saved apps and answers.
describe('PaymentDetectionService.detection', () => {
  it('uses the saved UPI apps and answers', async () => {
    const { service, settings } = setup({ access: 'granted', overlay: 'granted' });
    await settings.set('upiApps', ['cred', 'gpay']);
    await settings.set('upiNotifAnswers', { gpay: 'off' });
    const view = await service.detection();
    expect(view.apps.map((a) => [a.id, a.pill.text])).toEqual([
      ['cred', 'Not checked'],
      ['gpay', 'Off'],
    ]);
    expect(view.notifications.pill?.text).toBe('On');
  });
});

// SPEC.md F1, You're set: uses the apps picked in step 3, which are not saved until Go to Home.
describe('PaymentDetectionService.setupSummary', () => {
  it.each<{ case: string; sms: PermissionState; smsEnabled: boolean; expected: string }>([
    { case: 'SMS allowed and on', sms: 'granted', smsEnabled: true, expected: 'On' },
    { case: 'SMS not allowed', sms: 'undetermined', smsEnabled: false, expected: 'Not now' },
  ])('$case', async ({ sms, smsEnabled, expected }) => {
    const { service, settings } = setup({ access: 'granted', overlay: 'granted' });
    await settings.set('smsEnabled', smsEnabled);
    const rows = await service.setupSummary(['bhim'], sms);
    expect(rows.map((r) => r.label)).toEqual(['Notification access', 'BHIM', 'Bank SMS', 'Wallet card']);
    expect(rows.find((r) => r.id === 'sms')?.pill.text).toBe(expected);
  });
});
