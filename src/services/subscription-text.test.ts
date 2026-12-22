import type { BillingCycle, ReminderOffset } from '@/types/subscriptions';

import { offsetText, remindersText, subscriptionWords } from './subscription-text';

// design/README.md, "Up next card" and "Countdown hero".
describe('subscriptionWords', () => {
  const item = (over: { state?: 'trial' | 'active'; daysLeft: number; cycle?: BillingCycle }) => ({ state: 'active' as const, price: 11900, cycle: 'monthly' as const, chargeOn: '2026-11-28', ...over });
  it.each<{ case: string; item: ReturnType<typeof item>; count: string; line: string; short: string; when: string; per: string }>([
    { case: 'trial', item: item({ state: 'trial', daysLeft: 2 }), count: '2 days', line: 'of free trial left. Then ₹119 a month.', short: '₹119 a month from 28 Nov', when: 'In 2 days', per: 'after trial' },
    { case: 'paid plan', item: item({ daysLeft: 6 }), count: '6 days', line: 'until the ₹119 monthly charge.', short: '₹119 on Sat 28 Nov', when: 'In 6 days', per: 'a month' },
    { case: 'one day', item: item({ daysLeft: 1, cycle: 'yearly' }), count: '1 day', line: 'until the ₹119 yearly charge.', short: '₹119 on Sat 28 Nov', when: 'Tomorrow', per: 'a year' },
    { case: 'charge day', item: item({ daysLeft: 0 }), count: 'Today ', line: 'is the ₹119 monthly charge.', short: '₹119 on Sat 28 Nov', when: 'Today', per: 'a month' },
    { case: 'trial ends today', item: item({ state: 'trial', daysLeft: 0 }), count: 'Today ', line: 'the free trial ends. Then ₹119 a month.', short: '₹119 a month from 28 Nov', when: 'Today', per: 'after trial' },
  ])('$case', ({ item: input, count, line, short, when, per }) => {
    const words = subscriptionWords(input);
    expect({ ...words, count: `${words.count.num} ${words.count.unit}` }).toEqual({ count, line, short, when, per, date: 'Sat 28 Nov' });
  });
});

describe('offsetText', () => {
  it.each<{ offset: ReminderOffset; expected: string }>([
    { offset: { daysBefore: 3, time: '09:00' }, expected: '3 days before, 9:00 am' },
    { offset: { daysBefore: 1, time: '20:00' }, expected: '1 day before, 8:00 pm' },
    { offset: { daysBefore: 0, time: '00:30' }, expected: 'Same day, 12:30 am' },
  ])('$expected', ({ offset, expected }) => {
    expect(offsetText(offset)).toBe(expected);
  });
});

describe('remindersText', () => {
  it.each<{ days: number[]; expected: string }>([
    { days: [], expected: 'None' },
    { days: [1], expected: '1 day before' },
    { days: [1, 3], expected: '3 days and 1 day before' },
    { days: [3, 3], expected: '3 days before' },
    { days: [0], expected: 'Same day' },
    { days: [7, 1, 0], expected: '7 days, 1 day before and same day' },
  ])('$expected', ({ days, expected }) => {
    expect(remindersText(days.map((daysBefore) => ({ daysBefore, time: '09:00' })))).toBe(expected);
  });
});
