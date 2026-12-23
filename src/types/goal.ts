// The savings goal (SPEC.md section 7, F1, and section 8, Settings).
import type { Paise, PeriodKey } from './ledger';

export type GoalKind = 'goa' | 'ladakh' | 'scooter' | 'cushion';
export const GOAL_KINDS: readonly GoalKind[] = ['goa', 'ladakh', 'scooter', 'cushion'];

/** What the money set free each month is for. One at a time. */
export type SavingsGoal = {
  kind: GoalKind;
  name: string;
  price: Paise;
  /** Set free each month. */
  monthly: Paise;
  /** What a month cost before anything was set free. Kept for "saved so far" later. */
  usualSpend: Paise;
  /** The first month that counts: the one after it was set. */
  firstMonth: PeriodKey;
};
