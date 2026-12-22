import { entry } from '@/repositories/entries/contract';
import { subscription } from '@/repositories/subscriptions/contract';
import type { Entry } from '@/types/ledger';
import type { BillingCycle, Subscription } from '@/types/subscriptions';

import { chargesBetween, dialDays, monthCharges, monthlyCost, reminderTrack, runway, sortItems, subscriptionItem, subscriptionSpendSeries } from './subscription-view';

const RUPEE = 100;
const TODAY = '2026-12-10';
const ist = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`).toISOString();
const plan = (id: string, over: Partial<Subscription> = {}) => subscription(id, { name: id, ...over });
const paid = (id: string, subscriptionId: string, chargeOn: string, over: Partial<Entry> = {}) => entry(id, { amount: 149 * RUPEE, subscription: { id: subscriptionId, chargeOn }, ...over });

// SPEC.md section 15: monthly cost spreads longer plans over their months.
describe('monthlyCost', () => {
  it.each<{ cycle: BillingCycle; price: number; expected: number }>([
    { cycle: 'weekly', price: 120 * RUPEE, expected: 520 * RUPEE },
    { cycle: 'monthly', price: 149 * RUPEE, expected: 149 * RUPEE },
    { cycle: 'quarterly', price: 299 * RUPEE, expected: 9967 },
    { cycle: 'half_yearly', price: 600 * RUPEE, expected: 100 * RUPEE },
    { cycle: 'yearly', price: 1499 * RUPEE, expected: 12492 },
  ])('$cycle', ({ cycle, price, expected }) => {
    expect(monthlyCost([plan('a', { cycle, price })])).toBe(expected);
  });
  it('a trial counts, a cancelled plan does not, and none is 0', () => {
    expect(monthlyCost([plan('a', { state: 'trial', trialEndsOn: '2026-12-16' }), plan('b', { state: 'cancelled' })])).toBe(149 * RUPEE);
    expect(monthlyCost([])).toBe(0);
  });
});

describe('subscriptionItem', () => {
  it.each<{ case: string; over: Partial<Subscription>; expected: object }>([
    { case: 'next charge', over: {}, expected: { chargeOn: '2026-12-16', daysLeft: 6, kept: false, autopayOpen: false } },
    { case: 'kept for this charge', over: { keptChargeOn: '2026-12-16' }, expected: { kept: true } },
    { case: 'kept for the last charge', over: { keptChargeOn: '2026-11-16' }, expected: { kept: false } },
    { case: 'a charge not recorded yet shows the next one', over: { nextChargeOn: '2026-12-09', chargeDay: 9 }, expected: { chargeOn: '2027-01-09', daysLeft: 30 } },
    { case: 'cancelled with AutoPay not revoked', over: { state: 'cancelled', payMethod: 'upi_autopay', cancelChecks: { merchant: true, autopay: false } }, expected: { chargeOn: '2026-12-16', autopayOpen: true } },
    { case: 'cancelled with AutoPay revoked', over: { state: 'cancelled', payMethod: 'upi_autopay', cancelChecks: { merchant: false, autopay: true } }, expected: { autopayOpen: false } },
    { case: 'cancelled card plan', over: { state: 'cancelled' }, expected: { autopayOpen: false } },
    { case: 'a service from the list', over: { serviceKey: 'netflix', name: 'Family TV' }, expected: { initials: 'N', accent: 'coral' } },
    { case: 'its own name', over: { name: 'my gym plan' }, expected: { initials: 'MG' } },
  ])('$case', ({ over, expected }) => {
    expect(subscriptionItem(plan('a', over), TODAY, [])).toMatchObject(expected);
  });

  it('sorts live plans by charge and stopped ones by when they stopped', () => {
    const { live, stopped } = sortItems([plan('late', { nextChargeOn: '2027-01-02' }), plan('b'), plan('a'), plan('old', { state: 'cancelled', cancelledAt: ist('2026-10-01', '09:00') }), plan('new', { state: 'cancelled', cancelledAt: ist('2026-12-01', '09:00') })], TODAY, []);
    expect([live.map((i) => i.id), stopped.map((i) => i.id)]).toEqual([['a', 'b', 'late'], ['new', 'old']]);
  });
});

// design/README.md, "Price up": the last charge was more than the one before it.
describe('priceUp', () => {
  const cost = (on: string, rupees: number, over: Partial<Entry> = {}) => paid(on, 'a', on, { amount: rupees * RUPEE, ...over });
  it.each<{ case: string; over?: Partial<Subscription>; entries: Entry[]; expected: boolean }>([
    { case: 'no charges', entries: [], expected: false },
    { case: 'one charge', entries: [cost('2026-11-16', 199)], expected: false },
    { case: 'more than before', entries: [cost('2026-10-16', 149), cost('2026-11-16', 199)], expected: true },
    { case: 'any order', entries: [cost('2026-11-16', 199), cost('2026-10-16', 149)], expected: true },
    { case: 'the same', entries: [cost('2026-10-16', 149), cost('2026-11-16', 149)], expected: false },
    { case: 'less than before', entries: [cost('2026-10-16', 199), cost('2026-11-16', 149)], expected: false },
    { case: 'a rise two charges ago', entries: [cost('2026-09-16', 149), cost('2026-10-16', 199), cost('2026-11-16', 199)], expected: false },
    { case: 'the higher charge was refunded', entries: [cost('2026-10-16', 149), cost('2026-11-16', 199, { status: 'cancelled' })], expected: false },
    { case: 'another plan', entries: [cost('2026-10-16', 149), cost('2026-11-16', 199, { subscription: { id: 'b', chargeOn: '2026-11-16' } })], expected: false },
    { case: 'a trial', over: { state: 'trial', trialEndsOn: '2026-12-16' }, entries: [cost('2026-10-16', 149), cost('2026-11-16', 199)], expected: false },
    { case: 'a stopped plan', over: { state: 'cancelled' }, entries: [cost('2026-10-16', 149), cost('2026-11-16', 199)], expected: false },
  ])('$case', ({ over = {}, entries, expected }) => {
    expect(subscriptionItem(plan('a', over), TODAY, entries).priceUp).toBe(expected);
    expect(sortItems([plan('a', over)], TODAY, entries).live[0]?.priceUp ?? false).toBe(expected);
  });
});

// design/README.md, Runway: 3 px a day, 8 to 24 px, and a break over 14 days.
describe('runway', () => {
  it('leaves out Up next, marks months and scales gaps', () => {
    const { live } = sortItems([plan('up', { nextChargeOn: '2026-12-11' }), plan('a', { nextChargeOn: '2026-12-12' }), plan('b', { nextChargeOn: '2026-12-13' }), plan('c', { nextChargeOn: '2026-12-18' }), plan('d', { nextChargeOn: '2027-01-01' }), plan('e', { nextChargeOn: '2027-01-16' })], TODAY, []);
    expect(runway(live, 'up').map((r) => (r.kind === 'month' ? r.month : r.kind === 'gap' ? [r.height, r.later] : r.item.id))).toEqual(['2026-12', 'a', [8, null], 'b', [15, null], 'c', [24, null], '2027-01', 'd', [44, 15], 'e']);
  });
  it('is empty with one plan', () => {
    expect(runway(sortItems([plan('a')], TODAY, []).live, 'a')).toEqual([]);
  });
});

describe('chargesBetween', () => {
  const list = (subs: Subscription[], entries: Entry[], from = '2026-12-01', to = '2027-01-31') => chargesBetween(subs, entries, from, to).map((c) => `${c.on} ${c.subscriptionId} ${c.state} ${c.amount / RUPEE}`);
  it.each<{ case: string; subs: Subscription[]; entries?: Entry[]; expected: string[] }>([
    { case: 'what is still due', subs: [plan('a')], expected: ['2026-12-16 a due 149', '2027-01-16 a due 149'] },
    { case: 'a trial end, then a normal charge', subs: [plan('a', { state: 'trial', trialEndsOn: '2026-12-16' })], expected: ['2026-12-16 a trial 149', '2027-01-16 a due 149'] },
    { case: 'a recorded charge is paid, at what was paid', subs: [plan('a')], entries: [paid('x', 'a', '2026-12-16', { amount: 199 * RUPEE })], expected: ['2026-12-16 a paid 199', '2027-01-16 a due 149'] },
    { case: 'a refunded charge is gone, and not due again', subs: [plan('a')], entries: [paid('x', 'a', '2026-12-16', { status: 'cancelled' })], expected: ['2027-01-16 a due 149'] },
    { case: 'a cancelled plan keeps its history only', subs: [plan('a', { state: 'cancelled' })], entries: [paid('x', 'a', '2026-12-01')], expected: ['2026-12-01 a paid 149'] },
    { case: 'a deleted plan leaves', subs: [], entries: [paid('x', 'a', '2026-12-01')], expected: [] },
    { case: 'weekly', subs: [plan('a', { cycle: 'weekly', chargeDay: 1, nextChargeOn: '2027-01-18' })], expected: ['2027-01-18 a due 149', '2027-01-25 a due 149'] },
  ])('$case', ({ subs, entries = [], expected }) => {
    expect(list(subs, entries)).toEqual(expected);
  });
});

describe('spend', () => {
  it('a month with paid and due parts, largest first', () => {
    const month = monthCharges([plan('a', { cycle: 'weekly', chargeDay: 1, nextChargeOn: '2026-12-21' }), plan('b', { price: 500 * RUPEE })], [paid('x', 'a', '2026-12-07'), paid('y', 'a', '2026-12-14')], '2026-12');
    expect(month).toMatchObject({ total: 1096 * RUPEE, paid: 298 * RUPEE });
    expect(month.parts.map((p) => [p.subscriptionId, p.amount / RUPEE, p.paid])).toEqual([['b', 500, false], ['a', 298, true], ['a', 298, false]]);
  });
  it('12 months up to this one and 3 ahead; a yearly plan shows only in its month', () => {
    const series = subscriptionSpendSeries([plan('y', { cycle: 'yearly', price: 1499 * RUPEE, nextChargeOn: '2027-02-16' })], [paid('x', 'y', '2026-02-16', { amount: 1299 * RUPEE })], TODAY);
    expect(series).toHaveLength(15);
    expect([series[0].month, series[11].month, series[14].month]).toEqual(['2026-01', '2026-12', '2027-03']);
    expect(series.filter((m) => m.total > 0).map((m) => [m.month, m.total / RUPEE, m.paid / RUPEE])).toEqual([['2026-02', 1299, 1299], ['2027-02', 1499, 0]]);
  });
  it('no plans: 15 empty months', () => {
    expect(subscriptionSpendSeries([], [], TODAY).every((m) => m.total === 0 && m.parts.length === 0)).toBe(true);
  });
});

// design/README.md, Reminder track.
describe('reminderTrack', () => {
  const REMINDERS = [{ daysBefore: 3, time: '09:00' }, { daysBefore: 1, time: '20:00' }];
  const track = (over: Partial<Subscription>, now: string) => reminderTrack(plan('a', { reminders: REMINDERS, ...over }), 500 * RUPEE, now);
  it.each<{ case: string; over?: Partial<Subscription>; now: string; past: boolean[]; alarm: boolean[]; progress: number }>([
    { case: 'before the first', now: ist('2026-12-10', '09:00'), past: [false, false, false], alarm: [false, false, false], progress: 0 },
    { case: 'at the first', now: ist('2026-12-13', '09:00'), past: [true, false, false], alarm: [false, false, false], progress: 0 },
    { case: 'halfway to the second', now: ist('2026-12-14', '14:30'), past: [true, false, false], alarm: [false, false, false], progress: 0.25 },
    { case: 'a trial rings on the last one', over: { state: 'trial', trialEndsOn: '2026-12-16' }, now: ist('2026-12-15', '20:00'), past: [true, true, false], alarm: [false, true, false], progress: 0.5 },
    { case: '₹500 rings', over: { price: 500 * RUPEE }, now: ist('2026-12-10', '09:00'), past: [false, false, false], alarm: [false, true, false], progress: 0 },
  ])('$case', ({ over = {}, now, past, alarm, progress }) => {
    const result = track(over, now)!;
    expect([result.stops.map((s) => s.past), result.stops.map((s) => s.alarm)]).toEqual([past, alarm]);
    expect(result.progress).toBeCloseTo(progress, 2);
  });
  it.each<{ case: string; over: Partial<Subscription> }>([
    { case: 'reminders off', over: { remindersOn: false } },
    { case: 'cancelled', over: { state: 'cancelled' } },
    { case: 'no reminders', over: { reminders: [] } },
  ])('none: $case', ({ over }) => {
    expect(track(over, ist('2026-12-10', '09:00'))).toBeNull();
  });
});

// design/README.md, "Month dial": one bead for each day with a charge.
describe('dialDays', () => {
  const charge = (on: string, state: 'paid' | 'due' | 'trial' = 'due') => ({ subscriptionId: on, name: 'A', initials: 'A', accent: 'teal' as const, on, amount: 100, state });
  it.each<{ case: string; charges: ReturnType<typeof charge>[]; expected: [number, string, number, boolean][] }>([
    { case: 'no charges', charges: [], expected: [] },
    { case: 'days apart stay on the ring', charges: [charge('2026-12-14'), charge('2026-12-02', 'paid')], expected: [[2, 'paid', 100, false], [14, 'due', 100, false]] },
    { case: 'neighbours take turns', charges: [charge('2026-12-02'), charge('2026-12-03'), charge('2026-12-04')], expected: [[2, 'due', 100, false], [3, 'due', 100, true], [4, 'due', 100, false]] },
    { case: 'the last day and the 1st are neighbours on the dial', charges: [charge('2026-12-01'), charge('2026-12-31')], expected: [[1, 'due', 100, false], [31, 'due', 100, true]] },
    { case: 'the 1st and the last day, with neighbours earlier in the month', charges: ['01', '20', '21', '31'].map((d) => charge(`2026-12-${d}`)), expected: [[1, 'due', 100, false], [20, 'due', 100, false], [21, 'due', 100, true], [31, 'due', 100, true]] },
    { case: 'the 1st and the last three days take turns', charges: ['01', '29', '30', '31'].map((d) => charge(`2026-12-${d}`)), expected: [[1, 'due', 100, false], [29, 'due', 100, true], [30, 'due', 100, false], [31, 'due', 100, true]] },
    { case: 'the 30th of a 31-day month and the 1st are not', charges: [charge('2026-12-01'), charge('2026-12-30')], expected: [[1, 'due', 100, false], [30, 'due', 100, false]] },
    { case: 'two on one day are one bead, due before paid', charges: [charge('2026-12-02', 'paid'), charge('2026-12-02')], expected: [[2, 'due', 200, false]] },
    { case: 'a trial that ends comes first', charges: [charge('2026-12-02'), charge('2026-12-02', 'trial')], expected: [[2, 'trial', 200, false]] },
  ])('$case', ({ charges, expected }) => {
    expect(dialDays(charges).map((d) => [d.day, d.state, d.total, d.inner])).toEqual(expected);
  });
});
