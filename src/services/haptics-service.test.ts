import { testServices } from '@/testing/services';

// SPEC.md section 9: haptics, off when the setting is off.
describe('HapticsService', () => {
  it.each<{ case: string; enabled: boolean; fire: 'selection' | 'impact' | 'notify'; expected: string[] }>([
    { case: 'selection plays when on', enabled: true, fire: 'selection', expected: ['selection'] },
    { case: 'impact plays its level', enabled: true, fire: 'impact', expected: ['impact:light'] },
    { case: 'notify plays its kind', enabled: true, fire: 'notify', expected: ['notify:success'] },
    { case: 'nothing plays when the setting is off', enabled: false, fire: 'selection', expected: [] },
  ])('$case', async ({ enabled, fire, expected }) => {
    const { repos, services } = testServices();
    await services.settings.set('haptics', enabled);
    if (fire === 'selection') await services.haptics.selection();
    if (fire === 'impact') await services.haptics.impact('light');
    if (fire === 'notify') await services.haptics.notify('success');
    expect(repos.haptics.fired).toEqual(expected);
  });

  it('a device failure does not throw', async () => {
    const { repos, services } = testServices();
    repos.haptics.selection = () => Promise.reject(new Error('no vibrator'));
    await expect(services.haptics.selection()).resolves.toBeUndefined();
  });
});
