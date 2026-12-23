import { testServices } from '@/testing/services';
import type { SavingsGoal } from '@/types/goal';

import { type GoalEdit, goalForm, goalSummary } from './savings-goal';

const NOW = '2026-12-23T05:00:00.000Z';
const GOAL: SavingsGoal = { kind: 'goa', name: 'Goa', price: 20_000_00, monthly: 1_200_00, usualSpend: 13_657_00, firstMonth: '2027-01' };

// SPEC.md section 8, Settings: Savings goal.
describe('SavingsGoalService', () => {
  it('starts with none', async () => {
    const { services } = testServices(NOW);
    await expect(services.savingsGoal.get()).resolves.toBeNull();
  });

  it.each<{ case: string; edit: GoalEdit; expected: object | string }>([
    { case: 'saves', edit: { name: ' Goa with Ravi ', priceText: '25,000', monthlyText: '1500' }, expected: { name: 'Goa with Ravi', price: 25_000_00, monthly: 1_500_00 } },
    { case: 'paid for in one month', edit: { name: 'Goa', priceText: '2000', monthlyText: '2000' }, expected: { price: 2_000_00, monthly: 2_000_00 } },
    { case: 'no name', edit: { name: '  ', priceText: '2000', monthlyText: '100' }, expected: 'Give the goal a name.' },
    { case: 'name of 40', edit: { name: 'x'.repeat(40), priceText: '2000', monthlyText: '100' }, expected: { name: 'x'.repeat(40), price: 2_000_00, monthly: 100_00 } },
    { case: 'name of 41', edit: { name: 'x'.repeat(41), priceText: '2000', monthlyText: '100' }, expected: 'Keep the name to 40 characters.' },
    { case: 'no price', edit: { name: 'Goa', priceText: '', monthlyText: '100' }, expected: 'Enter what it costs.' },
    { case: 'zero price', edit: { name: 'Goa', priceText: '0', monthlyText: '100' }, expected: 'Enter what it costs.' },
    { case: 'no monthly amount', edit: { name: 'Goa', priceText: '2000', monthlyText: 'abc' }, expected: 'Enter how much you set free each month.' },
    { case: 'zero monthly amount', edit: { name: 'Goa', priceText: '2000', monthlyText: '0' }, expected: 'Enter how much you set free each month.' },
    // Onboarding can set one, so it can be edited too.
    { case: 'more a month than it costs', edit: { name: 'Goa', priceText: '2000', monthlyText: '5000' }, expected: { price: 2_000_00, monthly: 5_000_00 } },
  ])('edit: $case', async ({ edit, expected }) => {
    const { services } = testServices(NOW);
    await services.settings.set('savingsGoal', GOAL);
    if (typeof expected === 'string') {
      await expect(services.savingsGoal.save(edit)).rejects.toThrow(expected);
      await expect(services.savingsGoal.get()).resolves.toEqual(GOAL);
    } else {
      await services.savingsGoal.save(edit);
      await expect(services.savingsGoal.get()).resolves.toEqual({ ...GOAL, ...expected });
    }
  });

  it.each<{ case: string; goal: Partial<SavingsGoal>; expected: string }>([
    { case: 'the worked example', goal: {}, expected: '₹1,200 a month, May 2028' },
    { case: 'thousands of years away still has a line', goal: { price: 9_00_000_00, monthly: 100 }, expected: '₹1 a month, December 9999' },
    { case: 'paid for in the first month', goal: { monthly: 30_000_00 }, expected: '₹30,000 a month, January 2027' },
  ])('goalSummary: $case', ({ goal, expected }) => expect(goalSummary({ ...GOAL, ...goal })).toBe(expected));

  it('a first goal starts next month, with no usual spend known', async () => {
    const { services } = testServices(NOW);
    await services.savingsGoal.save({ name: 'New phone', priceText: '30000', monthlyText: '3000' });
    await expect(services.savingsGoal.get()).resolves.toEqual({ kind: 'cushion', name: 'New phone', price: 30_000_00, monthly: 3_000_00, usualSpend: 0, firstMonth: '2027-01' });
  });

  it('removes', async () => {
    const { services } = testServices(NOW);
    await services.settings.set('savingsGoal', GOAL);
    await services.savingsGoal.remove();
    await expect(services.savingsGoal.get()).resolves.toBeNull();
  });
});

describe('goalForm', () => {
  const goal = { kind: 'goa', name: 'Goa', price: 20_000_00, monthly: 1_200_00, usualSpend: 0, firstMonth: '2027-01' } as const;
  it.each([
    { case: 'no goal yet', input: null, expected: { name: '', priceText: '', monthlyText: '' } },
    { case: 'whole rupees', input: goal, expected: { name: 'Goa', priceText: '20000', monthlyText: '1200' } },
    { case: 'paise', input: { ...goal, monthly: 1_200_50 }, expected: { name: 'Goa', priceText: '20000', monthlyText: '1200.50' } },
  ])('$case', ({ input, expected }) => expect(goalForm(input)).toEqual(expected));
});
