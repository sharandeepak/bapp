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
