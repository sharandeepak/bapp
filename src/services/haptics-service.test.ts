import { testServices } from '@/testing/services';

// SPEC.md section 9: haptics, always on.
describe('HapticsService', () => {
  it.each<{ case: string; fire: 'selection' | 'impact' | 'notify'; expected: string[] }>([
    { case: 'selection plays', fire: 'selection', expected: ['selection'] },
    { case: 'impact plays its level', fire: 'impact', expected: ['impact:light'] },
    { case: 'notify plays its kind', fire: 'notify', expected: ['notify:success'] },
  ])('$case', async ({ fire, expected }) => {
    const { repos, services } = testServices();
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
