import type { BillingCycle, LocalDate, SubscriptionState } from '@/types/subscriptions';

import { chargeDayOf, nextChargeDate, upcomingCharges } from './subscription-dates';

// SPEC.md section 15: charge date.
describe('nextChargeDate', () => {
  it.each<{ case: string; on: LocalDate; cycle: BillingCycle; chargeDay: number; expected: LocalDate }>([
    { case: 'weekly', on: '2026-12-28', cycle: 'weekly', chargeDay: 1, expected: '2027-01-04' },
    { case: 'monthly', on: '2026-12-16', cycle: 'monthly', chargeDay: 16, expected: '2027-01-16' },
    { case: 'the 31st falls on 28 Feb', on: '2027-01-31', cycle: 'monthly', chargeDay: 31, expected: '2027-02-28' },
    { case: 'the 31st falls on 29 Feb in a leap year', on: '2028-01-31', cycle: 'monthly', chargeDay: 31, expected: '2028-02-29' },
    { case: 'and returns to the 31st', on: '2027-02-28', cycle: 'monthly', chargeDay: 31, expected: '2027-03-31' },
    { case: 'quarterly over a year end', on: '2026-11-30', cycle: 'quarterly', chargeDay: 30, expected: '2027-02-28' },
    { case: 'half-yearly', on: '2026-08-31', cycle: 'half_yearly', chargeDay: 31, expected: '2027-02-28' },
    { case: 'yearly on 29 Feb', on: '2028-02-29', cycle: 'yearly', chargeDay: 29, expected: '2029-02-28' },
    { case: 'yearly back to 29 Feb in the next leap year', on: '2031-02-28', cycle: 'yearly', chargeDay: 29, expected: '2032-02-29' },
  ])('$case', ({ on, cycle, chargeDay, expected }) => {
    expect(nextChargeDate(on, cycle, chargeDay)).toBe(expected);
  });
});

describe('chargeDayOf', () => {
  it.each<{ on: LocalDate; cycle: BillingCycle; expected: number }>([
    { on: '2026-12-31', cycle: 'monthly', expected: 31 },
    { on: '2026-12-20', cycle: 'weekly', expected: 7 },
  ])('$cycle on $on is $expected', ({ on, cycle, expected }) => {
    expect(chargeDayOf(on, cycle)).toBe(expected);
  });
});

// SPEC.md section 15: the two charges reminders and events are planned for. They move on with the
// days, whether or not the last charge was recorded yet.
describe('upcomingCharges', () => {
  const plan = { state: 'active' as SubscriptionState, cycle: 'monthly' as BillingCycle, chargeDay: 31, nextChargeOn: '2027-01-31', trialEndsOn: null as LocalDate | null };
  it.each<{ case: string; over: Partial<typeof plan>; today: LocalDate; expected: [LocalDate, boolean][] }>([
    { case: 'the next two', over: {}, today: '2027-01-10', expected: [['2027-01-31', false], ['2027-02-28', false]] },
    { case: 'a charge today still counts', over: {}, today: '2027-01-31', expected: [['2027-01-31', false], ['2027-02-28', false]] },
    { case: 'the day after, it moves on', over: {}, today: '2027-02-01', expected: [['2027-02-28', false], ['2027-03-31', false]] },
    { case: 'bapp closed for months', over: {}, today: '2027-05-10', expected: [['2027-05-31', false], ['2027-06-30', false]] },
    { case: 'a trial: only its end is a trial end', over: { state: 'trial', trialEndsOn: '2027-01-31' }, today: '2027-01-10', expected: [['2027-01-31', true], ['2027-02-28', false]] },
    { case: 'a trial that ended', over: { state: 'trial', trialEndsOn: '2027-01-31' }, today: '2027-02-01', expected: [['2027-02-28', false], ['2027-03-31', false]] },
    { case: 'cancelled: none', over: { state: 'cancelled' }, today: '2027-01-10', expected: [] },
  ])('$case', ({ over, today, expected }) => {
    expect(upcomingCharges({ ...plan, ...over }, today).map((c) => [c.on, c.trialEnd])).toEqual(expected);
  });
});
