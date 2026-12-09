import { MemorySettingsRepository } from '@/repositories/settings/memory';
import type { Settings } from '@/types/settings';

import { fixedClock } from './clock';
import { SettingsService } from './settings-service';

const NOW = '2026-12-01T04:30:00.000Z';

async function serviceWith(stored: Partial<Settings>) {
  const repo = new MemorySettingsRepository();
  for (const [key, value] of Object.entries(stored)) {
    await repo.set(key as keyof Settings, value as never, NOW);
  }
  return new SettingsService(repo, fixedClock(NOW));
}

// SPEC.md section 3: settings keys and their defaults.
describe('SettingsService.get', () => {
  it.each<{ case: string; stored: Partial<Settings>; key: keyof Settings; expected: unknown }>([
    { case: 'default theme when never saved', stored: {}, key: 'theme', expected: 'system' },
    { case: 'default haptics on when never saved', stored: {}, key: 'haptics', expected: true },
    { case: 'default SMS off when never saved', stored: {}, key: 'smsEnabled', expected: false },
    { case: 'default scan camera is the back one when never saved', stored: {}, key: 'scanCamera', expected: 'back' },
    { case: 'saved front scan camera is kept', stored: { scanCamera: 'front' }, key: 'scanCamera', expected: 'front' },
    { case: 'ask about new merchants is on when never saved', stored: {}, key: 'askNewMerchants', expected: true },
    { case: 'ask about new merchants turned off is kept', stored: { askNewMerchants: false }, key: 'askNewMerchants', expected: false },
    { case: 'reading payment notifications is off when never saved', stored: {}, key: 'notificationsEnabled', expected: false },
    { case: 'no UPI app notification answers when never saved', stored: {}, key: 'upiNotifAnswers', expected: {} },
    { case: 'saved UPI app notification answers are kept', stored: { upiNotifAnswers: { gpay: 'on', cred: 'off' } }, key: 'upiNotifAnswers', expected: { gpay: 'on', cred: 'off' } },
    { case: 'saving notification samples is off when never saved', stored: {}, key: 'notificationSamples', expected: false },
    { case: 'saved value beats the default', stored: { theme: 'dark' }, key: 'theme', expected: 'dark' },
    { case: 'saved false is kept, not replaced by the default', stored: { haptics: false }, key: 'haptics', expected: false },
    { case: 'saved list round-trips', stored: { upiApps: ['gpay', 'bhim'] }, key: 'upiApps', expected: ['gpay', 'bhim'] },
  ])('$case', async ({ stored, key, expected }) => {
    const service = await serviceWith(stored);
    await expect(service.get(key)).resolves.toEqual(expected);
  });
});

// SPEC.md section 8: root layout sends you to onboarding while onboardedAt is empty.
describe('SettingsService.isOnboarded', () => {
  it.each<{ case: string; stored: Partial<Settings>; expected: boolean }>([
    { case: 'never onboarded', stored: {}, expected: false },
    { case: 'onboardedAt saved as null', stored: { onboardedAt: null }, expected: false },
    { case: 'onboardedAt saved', stored: { onboardedAt: NOW }, expected: true },
  ])('$case', async ({ stored, expected }) => {
    const service = await serviceWith(stored);
    await expect(service.isOnboarded()).resolves.toBe(expected);
  });
});

describe('SettingsService.get copies', () => {
  it('changing a returned list does not change the stored setting', async () => {
    const service = await serviceWith({ upiApps: ['gpay'] });
    (await service.get('upiApps')).push('bhim');
    await expect(service.get('upiApps')).resolves.toEqual(['gpay']);
  });
});

describe('SettingsService.subscribe', () => {
  it.each<{ case: string; unsubscribeFirst: boolean; expected: string[] }>([
    { case: 'listener hears each saved key', unsubscribeFirst: false, expected: ['theme', 'haptics'] },
    { case: 'unsubscribed listener hears nothing', unsubscribeFirst: true, expected: [] },
  ])('$case', async ({ unsubscribeFirst, expected }) => {
    const service = await serviceWith({});
    const heard: string[] = [];
    const unsubscribe = service.subscribe((key) => heard.push(key));
    if (unsubscribeFirst) unsubscribe();
    await service.set('theme', 'dark');
    await service.set('haptics', false);
    expect(heard).toEqual(expected);
  });
});
