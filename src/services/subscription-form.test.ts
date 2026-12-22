import { subscription } from '@/repositories/subscriptions/contract';
import type { ReminderOffset, Subscription } from '@/types/subscriptions';

import { addReminder, formStart, removeReminder } from './subscription-form';

const at = (daysBefore: number, time = '09:00'): ReminderOffset => ({ daysBefore, time });

// SPEC.md section 15: up to 5 reminders for a plan.
describe('addReminder', () => {
  it.each<{ case: string; list: ReminderOffset[]; added: ReminderOffset; expected: ReminderOffset[] }>([
    { case: 'to none', list: [], added: at(3), expected: [at(3)] },
    { case: 'furthest first', list: [at(1, '20:00')], added: at(7), expected: [at(7), at(1, '20:00')] },
    { case: 'one day, by time', list: [at(1, '20:00')], added: at(1), expected: [at(1), at(1, '20:00')] },
    { case: 'a repeat changes nothing', list: [at(3)], added: at(3), expected: [at(3)] },
    { case: 'the fifth', list: [at(7), at(5), at(3), at(2)], added: at(1), expected: [at(7), at(5), at(3), at(2), at(1)] },
  ])('$case', ({ list, added, expected }) => {
    expect(addReminder(list, added)).toEqual(expected);
  });
  it('refuses a sixth', () => {
    expect(() => addReminder([at(7), at(5), at(3), at(2), at(1)], at(0))).toThrow('Set up to 5 reminders.');
  });
});

describe('removeReminder', () => {
  it.each<{ case: string; removed: ReminderOffset; expected: ReminderOffset[] }>([
    { case: 'the one with that time', removed: at(1), expected: [at(1, '20:00')] },
    { case: 'one that is not there', removed: at(3), expected: [at(1), at(1, '20:00')] },
  ])('$case', ({ removed, expected }) => {
    expect(removeReminder([at(1), at(1, '20:00')], removed)).toEqual(expected);
  });
});

// SPEC.md section 15, Add and edit: the date the form opens on is the one every screen shows.
describe('formStart', () => {
  const trial = { state: 'trial', trialEndsOn: '2026-12-16' } as const;
  it.each<{ case: string; over?: Partial<Subscription>; today: string; expected: ReturnType<typeof formStart> }>([
    { case: 'the next charge', today: '2026-12-10', expected: { trial: false, nextChargeOn: '2026-12-16' } },
    { case: 'the day after a charge not recorded yet: the next one', today: '2026-12-17', expected: { trial: false, nextChargeOn: '2027-01-16' } },
    { case: 'a trial', over: trial, today: '2026-12-16', expected: { trial: true, nextChargeOn: '2026-12-16' } },
    { case: 'a trial that just ended', over: trial, today: '2026-12-17', expected: { trial: false, nextChargeOn: '2027-01-16' } },
    { case: 'a cancelled trial still running stays a trial', over: { ...trial, state: 'cancelled' }, today: '2026-12-10', expected: { trial: true, nextChargeOn: '2026-12-16' } },
    { case: 'a cancelled plan keeps its saved date', over: { state: 'cancelled' }, today: '2027-03-01', expected: { trial: false, nextChargeOn: '2026-12-16' } },
  ])('$case', ({ over, today, expected }) => {
    expect(formStart(subscription('s', over), today)).toEqual(expected);
  });
});
