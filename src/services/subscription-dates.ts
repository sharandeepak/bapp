// SPEC.md section 15: when a subscription charges.
import { addDays, weekdayOf } from '@/lib/days';
import type { BillingCycle, LocalDate, Subscription } from '@/types/subscriptions';

const MONTHS: Record<Exclude<BillingCycle, 'weekly'>, number> = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 };

/** The day the plan charges on: the day of the month, or the weekday for a weekly plan (1 Monday). */
export function chargeDayOf(on: LocalDate, cycle: BillingCycle): number {
  return cycle === 'weekly' ? weekdayOf(on) : Number(on.slice(8));
}

/** The charge after `on`. A plan on the 31st charges on the last day of a shorter month, then on the 31st again. */
export function nextChargeDate(on: LocalDate, cycle: BillingCycle, chargeDay: number): LocalDate {
  if (cycle === 'weekly') return addDays(on, 7);
  const [year, month] = on.split('-').map(Number);
  const target = month - 1 + MONTHS[cycle];
  const lastDay = new Date(Date.UTC(year, target + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, target, Math.min(chargeDay, lastDay))).toISOString().slice(0, 10);
}

export type UpcomingCharge = { on: LocalDate; trialEnd: boolean };

/**
 * The charges reminders and calendar events are planned for: the first `count` on or after `today`.
 * They move on with the days, also while bapp has not recorded the last one. None once cancelled.
 */
export function upcomingCharges(
  plan: Pick<Subscription, 'state' | 'cycle' | 'chargeDay' | 'nextChargeOn' | 'trialEndsOn'>,
  today: LocalDate,
  count = 2,
): UpcomingCharge[] {
  if (plan.state === 'cancelled') return [];
  const charges: UpcomingCharge[] = [];
  for (let on = plan.nextChargeOn; charges.length < count; on = nextChargeDate(on, plan.cycle, plan.chargeDay)) {
    if (on >= today) charges.push({ on, trialEnd: plan.state === 'trial' && on === plan.trialEndsOn });
  }
  return charges;
}
