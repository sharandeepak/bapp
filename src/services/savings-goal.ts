// SPEC.md section 8, Settings: the savings goal. One at a time, set in onboarding or here.
import { formatINR, parseAmountInput } from '@/lib/money';
import { nextPeriodKey, periodKeyOf } from '@/lib/period';
import { monthYear } from '@/lib/labels';
import type { SavingsGoal } from '@/types/goal';
import type { Paise } from '@/types/ledger';

import type { ServiceDeps } from './index';
import { goalMonth, monthsToGoal } from './set-free-plan';

const NAME_LIMIT = 40;

/** The Settings form: amounts as typed, in rupees. */
export type GoalEdit = { name: string; priceText: string; monthlyText: string };

/** A goal that cannot be saved, with a message for the form. */
export class SavingsGoalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SavingsGoalError';
  }
}

const typed = (amount: Paise): string => (amount % 100 === 0 ? String(amount / 100) : (amount / 100).toFixed(2));

/** The form as it opens. */
export const goalForm = (goal: SavingsGoal | null): GoalEdit => (goal ? { name: goal.name, priceText: typed(goal.price), monthlyText: typed(goal.monthly) } : { name: '', priceText: '', monthlyText: '' });

/** "₹1,200 a month, May 2028". */
export const goalSummary = (goal: SavingsGoal): string => `${formatINR(goal.monthly)} a month, ${monthYear(goalMonth(goal.firstMonth, monthsToGoal(goal.price, goal.monthly)))}`;

export class SavingsGoalService {
  constructor(private readonly deps: Pick<ServiceDeps, 'settings' | 'clock'>) {}

  get(): Promise<SavingsGoal | null> {
    return this.deps.settings.get('savingsGoal');
  }

  /** Saves the form. The goal keeps its picture, first month and usual spend; a first one starts next month. */
  async save(edit: GoalEdit): Promise<void> {
    const name = edit.name.trim();
    if (name === '') throw new SavingsGoalError('Give the goal a name.');
    if (name.length > NAME_LIMIT) throw new SavingsGoalError(`Keep the name to ${NAME_LIMIT} characters.`);
    const price = parseAmountInput(edit.priceText);
    if (!price) throw new SavingsGoalError('Enter what it costs.');
    const monthly = parseAmountInput(edit.monthlyText);
    if (!monthly) throw new SavingsGoalError('Enter how much you set free each month.');
    const before = (await this.get()) ?? { kind: 'cushion' as const, usualSpend: 0, firstMonth: nextPeriodKey(periodKeyOf(this.deps.clock.now())) };
    await this.deps.settings.set('savingsGoal', { ...before, name, price, monthly });
  }

  remove(): Promise<void> {
    return this.deps.settings.set('savingsGoal', null);
  }
}
