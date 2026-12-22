import { subscription } from '@/repositories/subscriptions/contract';
import type { Subscription } from '@/types/subscriptions';

import { planReminders } from './reminder-plan';

const RUPEE = 100;
const settings = { alarmThreshold: 500 * RUPEE };
const DEFAULTS = [{ daysBefore: 3, time: '09:00' }, { daysBefore: 1, time: '20:00' }];
/** ₹149 on 16 Dec 2026, then 16 Jan 2027. */
const plan = (over: Partial<Subscription> = {}) => subscription('s', { reminders: DEFAULTS, ...over });
const ist = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`).toISOString();

/** "13 09:00 offset", with "final" and "alarm" when set. Local time in India. */
const label = (r: ReturnType<typeof planReminders>[number]) => {
  const local = new Date(Date.parse(r.at) + 5.5 * 3_600_000).toISOString();
  return [local.slice(5, 10), local.slice(11, 16), r.kind, ...(r.final ? ['final'] : []), ...(r.alarm ? ['alarm'] : [])].join(' ');
};
const DEC = ['12-13 09:00 offset', '12-14 09:00 repeat', '12-15 20:00 offset final'];
const JAN = ['01-13 09:00 offset', '01-14 09:00 repeat', '01-15 20:00 offset final'];

// SPEC.md section 15: reminder plan, for the next two charges, each on its own.
describe('planReminders', () => {
  it.each<{ case: string; over?: Partial<Subscription>; now?: string; expected: string[] }>([
    { case: 'both charges: 3 days, the repeat between, the evening before', expected: [...DEC, ...JAN] },
    { case: 'a time already past is skipped', now: ist('2026-12-14', '09:00'), expected: [DEC[2], ...JAN] },
    { case: 'one minute before it still comes', now: ist('2026-12-14', '08:59'), expected: [DEC[1], DEC[2], ...JAN] },
    { case: 'all of this charge past: the next one stays', now: ist('2026-12-15', '20:00'), expected: JAN },
    { case: 'a week ahead repeats every morning', over: { reminders: [{ daysBefore: 7, time: '18:00' }], cycle: 'yearly' }, expected: ['12-09 18:00 offset', '12-10 09:00 repeat', '12-11 09:00 repeat', '12-12 09:00 repeat', '12-13 09:00 repeat', '12-14 09:00 repeat', '12-15 09:00 repeat final', '12-09 18:00 offset', '12-10 09:00 repeat', '12-11 09:00 repeat', '12-12 09:00 repeat', '12-13 09:00 repeat', '12-14 09:00 repeat', '12-15 09:00 repeat final'] },
    { case: 'two on one day both come, with no repeat that day', over: { reminders: [{ daysBefore: 1, time: '20:00' }, { daysBefore: 1, time: '08:00' }] }, expected: ['12-15 08:00 offset', '12-15 20:00 offset final', '01-15 08:00 offset', '01-15 20:00 offset final'] },
    { case: 'the same reminder twice comes once', over: { reminders: [DEFAULTS[1], DEFAULTS[1]] }, expected: [DEC[2], JAN[2]] },
    { case: 'on the charge day, repeats stop the day before', over: { reminders: [{ daysBefore: 2, time: '09:00' }, { daysBefore: 0, time: '08:00' }] }, expected: ['12-14 09:00 offset', '12-15 09:00 repeat', '12-16 08:00 offset final', '01-14 09:00 offset', '01-15 09:00 repeat', '01-16 08:00 offset final'] },
    { case: '₹499 stays quiet', over: { price: 499 * RUPEE }, expected: [...DEC, ...JAN] },
    { case: '₹500 rings on the final one', over: { price: 500 * RUPEE }, expected: [DEC[0], DEC[1], `${DEC[2]} alarm`, JAN[0], JAN[1], `${JAN[2]} alarm`] },
    { case: 'a trial rings at any price; its next charge follows the threshold', over: { state: 'trial', trialEndsOn: '2026-12-16' }, expected: [DEC[0], DEC[1], `${DEC[2]} alarm`, ...JAN] },
    { case: 'a dear trial rings for both', over: { state: 'trial', trialEndsOn: '2026-12-16', price: 1500 * RUPEE }, expected: [DEC[0], DEC[1], `${DEC[2]} alarm`, JAN[0], JAN[1], `${JAN[2]} alarm`] },
    { case: '"Keep it" on this charge leaves the next', over: { keptChargeOn: '2026-12-16' }, expected: JAN },
    { case: '"Keep it" on an old charge changes nothing', over: { keptChargeOn: '2026-11-16' }, expected: [...DEC, ...JAN] },
    { case: '"Keep it" on the second charge covers the first too', over: { keptChargeOn: '2027-01-16' }, expected: [] },
    { case: 'a weekly plan reminded over a week ahead: at one time, only the nearer charge reminds', over: { reminders: [{ daysBefore: 8, time: '09:00' }], cycle: 'weekly', price: 500 * RUPEE }, now: ist('2026-12-14', '10:00'), expected: ['12-15 09:00 repeat final alarm', '12-16 09:00 repeat', '12-17 09:00 repeat', '12-18 09:00 repeat', '12-19 09:00 repeat', '12-20 09:00 repeat', '12-21 09:00 repeat', '12-22 09:00 repeat final alarm'] },
    { case: 'reminders off: none', over: { remindersOn: false }, expected: [] },
    { case: 'no reminder set: none', over: { reminders: [] }, expected: [] },
    { case: 'cancelled: none', over: { state: 'cancelled' }, expected: [] },
  ])('$case', ({ over, now = ist('2026-12-01', '10:00'), expected }) => {
    expect(planReminders(plan(over), settings, now).map(label)).toEqual(expected);
  });
});
