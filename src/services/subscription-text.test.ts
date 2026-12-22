import type { BillingCycle, ReminderOffset } from '@/types/subscriptions';

import { offsetText, remindersLine, remindersText, subscriptionWords } from './subscription-text';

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

// design `subs-form` and `settings-subs`: the day before at 17:00 or later is "evening".
describe('remindersText and remindersLine', () => {
  const at = (daysBefore: number, time = '09:00') => ({ daysBefore, time });
  it.each<{ reminders: ReminderOffset[]; text: string; line: string }>([
    { reminders: [], text: 'None', line: 'None' },
    { reminders: [at(1)], text: '1 day before', line: '1 day before' },
    { reminders: [at(1, '16:59')], text: '1 day before', line: '1 day before' },
    { reminders: [at(1, '17:00')], text: 'Evening before', line: 'The evening before' },
    { reminders: [at(1, '17:00'), at(1, '20:00')], text: 'Evening before', line: 'The evening before' },
    { reminders: [at(0), at(1, '20:00')], text: 'Evening before and same day', line: 'The evening before, and the same day' },
    { reminders: [at(1, '20:00'), at(3)], text: '3 days and evening before', line: '3 days before, and the evening before' },
    { reminders: [at(1), at(3)], text: '3 days and 1 day before', line: '3 days before, and 1 day before' },
    { reminders: [at(1), at(1, '20:00')], text: '1 day and evening before', line: '1 day before, and the evening before' },
    { reminders: [at(3), at(3, '20:00')], text: '3 days before', line: '3 days before' },
    { reminders: [at(0)], text: 'Same day', line: 'Same day' },
    { reminders: [at(7), at(1), at(0)], text: '7 days, 1 day before and same day', line: '7 days before, 1 day before, and the same day' },
  ])('$text', ({ reminders, text, line }) => {
    expect([remindersText(reminders), remindersLine(reminders)]).toEqual([text, line]);
  });
});
