import { MemorySettingsRepository } from '@/repositories/settings/memory';
import { testServices } from '@/testing/services';
import type { UpiAppId } from '@/types/settings';

import type { OnboardingPlan } from './onboarding-service';
import { defaultWallets } from './set-free-plan';

const NOW = '2026-12-23T05:00:00.000Z';
const PLAN: OnboardingPlan = { wallets: defaultWallets(), goal: { kind: 'goa', price: 20_000_00, monthly: 1_200_00, usualSpend: 13_657_00 } };

// SPEC.md section 7, F1 step 8: what Done saves.
describe('OnboardingService.finish', () => {
  function setup(installed: UpiAppId[] = []) {
    const t = testServices(NOW);
    jest.spyOn(t.repos.upiApps, 'isInstalled').mockImplementation(async (app) => installed.includes(app));
    return t;
  }

  it('saves wallets, the goal from next month, and marks onboarding done', async () => {
    const { services } = setup();
    await services.onboarding.finish(PLAN);
    expect((await services.wallets.list()).map((w) => [w.name, w.monthlyAmount / 100])).toEqual([['Food', 1000], ['Entertainment', 500], ['Other', 0]]);
    await expect(services.settings.get('savingsGoal')).resolves.toEqual({ kind: 'goa', name: 'Goa', price: 20_000_00, monthly: 1_200_00, usualSpend: 13_657_00, firstMonth: '2027-01' });
    await expect(services.settings.isOnboarded()).resolves.toBe(true);
  });

  it.each<{ case: string; installed: UpiAppId[]; expected: UpiAppId[] }>([
    { case: 'the installed ones, in order', installed: ['bhim', 'phonepe'], expected: ['phonepe', 'bhim'] },
    { case: 'none found: the usual three', installed: [], expected: ['gpay', 'phonepe', 'paytm'] },
  ])('UPI apps: $case', async ({ installed, expected }) => {
    const { services } = setup(installed);
    await services.onboarding.finish(PLAN);
    await expect(services.settings.get('upiApps')).resolves.toEqual(expected);
    await expect(services.settings.get('preferredUpiApp')).resolves.toBe(expected[0]);
  });

  it('no goal saves none, also after an earlier try saved one', async () => {
    const { services, repos } = setup();
    const insert = jest.spyOn(repos.wallets, 'insertMany').mockRejectedValueOnce(new Error('disk full'));
    await expect(services.onboarding.finish(PLAN)).rejects.toThrow('disk full');
    await expect(services.settings.isOnboarded()).resolves.toBe(false);
    insert.mockRestore();
    await services.onboarding.finish({ ...PLAN, goal: null });
    await expect(services.settings.get('savingsGoal')).resolves.toBeNull();
  });

  // Each write of the finish fails once; the person may go back and change the plan before trying again.
  const OTHER_PLAN: OnboardingPlan = {
    wallets: [
      { name: 'Groceries', icon: '🛒', colorKey: 'teal', categoryTag: 'groceries', monthlyAmount: 3_000_00, unusedMoney: 'expire' },
      { name: 'Food', icon: '🍜', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 1_500_00, unusedMoney: 'expire' },
    ],
    goal: { kind: 'scooter', price: 80_000_00, monthly: 500_00, usualSpend: 9_000_00 },
  };
  const saved = async ({ services }: ReturnType<typeof setup>) => (await services.wallets.list()).map((w) => [w.name, w.monthlyAmount / 100]).sort();
  describe.each(['savingsGoal', 'upiApps', 'preferredUpiApp', 'lastCycleKey', 'onboardedAt'] as const)('saving %s fails once', (failing) => {
    it.each<{ case: string; second: OnboardingPlan; wallets: [string, number][]; goal: string }>([
      { case: 'the same plan', second: PLAN, wallets: [['Entertainment', 500], ['Food', 1000], ['Other', 0]], goal: 'goa' },
      { case: 'another plan', second: OTHER_PLAN, wallets: [['Food', 1500], ['Groceries', 3000], ['Other', 0]], goal: 'scooter' },
    ])('then $case', async ({ second, wallets, goal }) => {
      const t = setup();
      const real = t.repos.settings.set.bind(t.repos.settings);
      let failed = false;
      jest.spyOn(t.repos.settings, 'set').mockImplementation(async (key, ...rest) => {
        if (key === failing && !failed) {
          failed = true;
          throw new Error('disk full');
        }
        return real(key, ...rest);
      });
      await expect(t.services.onboarding.finish(PLAN)).rejects.toThrow('disk full');
      await expect(t.services.settings.isOnboarded()).resolves.toBe(false);
      await t.services.onboarding.finish(second);
      expect(await saved(t)).toEqual(wallets);
      await expect(t.services.settings.get('savingsGoal')).resolves.toMatchObject({ kind: goal });
      await expect(t.services.settings.isOnboarded()).resolves.toBe(true);
      // Every wallet has its money once.
      expect((await t.services.wallets.list()).every((w) => w.available > 0 || w.isSystem)).toBe(true);
    });
  });

  it('a third try brings a dropped wallet back', async () => {
    const t = setup();
    const onboarded = jest.spyOn(t.repos.settings, 'set');
    const real = MemorySettingsRepository.prototype.set.bind(t.repos.settings);
    let failures = 2;
    onboarded.mockImplementation(async (key, ...rest) => {
      if (key === 'onboardedAt' && failures-- > 0) throw new Error('disk full');
      return real(key, ...rest);
    });
    await expect(t.services.onboarding.finish(PLAN)).rejects.toThrow('disk full');
    await expect(t.services.onboarding.finish(OTHER_PLAN)).rejects.toThrow('disk full');
    await t.services.onboarding.finish(PLAN);
    expect(await saved(t)).toEqual([['Entertainment', 500], ['Food', 1000], ['Other', 0]]);
  });

  it('a second finish changes nothing', async () => {
    const { services } = setup();
    await services.onboarding.finish(PLAN);
    await expect(services.onboarding.finish({ ...PLAN, goal: null })).rejects.toThrow('Setup is already done.');
    await expect(services.settings.get('savingsGoal')).resolves.toMatchObject({ kind: 'goa' });
  });
});
