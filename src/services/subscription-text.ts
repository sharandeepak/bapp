// The words of a reminder and of a calendar event (SPEC.md section 15).
import { daysBetween } from '@/lib/days';
import { clockTime, shortDay, weekdayDay } from '@/lib/labels';
import { formatINR } from '@/lib/money';
import { dayKeyOf } from '@/lib/period';
import type { BillingCycle, ChargeEvent, LocalDate, PlannedReminder, ReminderOffset, Subscription } from '@/types/subscriptions';

import { UPI_APP_NAMES } from './payment-service';
import type { SubscriptionItem } from './subscription-view';

const PER: Record<BillingCycle, string> = { weekly: 'a week', monthly: 'a month', quarterly: 'a quarter', half_yearly: 'every 6 months', yearly: 'a year' };

/** "₹119 a month". */
export const pricePerCycle = ({ price, cycle }: Pick<Subscription, 'price' | 'cycle'>) => `${formatINR(price)} ${PER[cycle]}`;

/** "AutoPay in GPay", "Card". */
export function paysWith({ payMethod, upiApp }: Pick<Subscription, 'payMethod' | 'upiApp'>): string {
  if (payMethod === 'upi_autopay') return upiApp ? `AutoPay in ${UPI_APP_NAMES[upiApp]}` : 'UPI AutoPay';
  return { card: 'Card', app_store: 'App store', other: 'Other' }[payMethod];
}

/** "Today", "Tomorrow", "In 6 days". */
export function inDays(days: number): string {
  return days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
}

/** What a reminder says. `trialEnd`: the charge ends a free trial. */
export function reminderText(subscription: Subscription, reminder: PlannedReminder, trialEnd: boolean): { title: string; body: string } {
  const when = inDays(daysBetween(dayKeyOf(reminder.at), reminder.chargeOn)).toLowerCase();
  const through = { upi_autopay: ` through ${paysWith(subscription)}`, card: ' by card', app_store: ' through the app store', other: '' }[subscription.payMethod];
  const day = shortDay(reminder.chargeOn);
  return trialEnd
    ? { title: `${subscription.name} trial ends ${when}`, body: `Then ${pricePerCycle(subscription)} from ${day}${through}. Keep it?` }
    : { title: `${subscription.name} renews ${when}`, body: `${formatINR(subscription.price)} on ${day}${through}. Keep it?` };
}

/** Google Calendar takes five alerts on an event. */
const ALERT_LIMIT = 5;
/** The event starts at 09:00 (`CalendarRepository`). */
const START_MINUTES = 9 * 60;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** The event for one charge. `quiet`: you answered it or turned its reminders off, so it has no alerts. */
export function chargeEvent(subscription: Subscription, day: LocalDate, { trialEnd, quiet }: { trialEnd: boolean; quiet: boolean }): ChargeEvent {
  const alerts = (reminders: ReminderOffset[]) =>
    [...new Set(reminders.map((r) => r.daysBefore * 24 * 60 + START_MINUTES - minutesOf(r.time)))]
      .filter((minutes) => minutes >= 0)
      .sort((a, b) => b - a)
      .slice(-ALERT_LIMIT);
  return {
    title: `${subscription.name}${trialEnd ? ' trial ends' : ''}, ${formatINR(subscription.price)}`,
    day,
    alertMinutes: quiet ? [] : alerts(subscription.reminders),
  };
}

const ADJECTIVE: Record<BillingCycle, string> = { weekly: 'weekly', monthly: 'monthly', quarterly: 'quarterly', half_yearly: 'half-yearly', yearly: 'yearly' };

/** The words of one plan on the tab and on its screen. */
export type SubscriptionWords = {
  /** "6" and "days", or "Today" and nothing. */
  count: { num: string; unit: string };
  /** Under the count: "of free trial left. Then ₹119 a month." */
  line: string;
  /** Beside a small count: "₹119 a month from 28 Nov". */
  short: string;
  /** "Sat 28 Nov". */
  date: string;
  /** "In 6 days". */
  when: string;
  /** Under the price: "a month", or "after trial". */
  per: string;
};

export function subscriptionWords(item: Pick<SubscriptionItem, 'state' | 'price' | 'cycle' | 'chargeOn' | 'daysLeft'>): SubscriptionWords {
  const { state, price, cycle, chargeOn, daysLeft } = item;
  const trial = state === 'trial';
  const today = daysLeft <= 0;
  const charge = `the ${formatINR(price)} ${ADJECTIVE[cycle]} charge`;
  return {
    count: today ? { num: 'Today', unit: '' } : { num: String(daysLeft), unit: daysLeft === 1 ? 'day' : 'days' },
    line: trial ? `${today ? 'the free trial ends.' : 'of free trial left.'} Then ${pricePerCycle(item)}.` : `${today ? 'is' : 'until'} ${charge}.`,
    short: trial ? `${pricePerCycle(item)} from ${shortDay(chargeOn)}` : `${formatINR(price)} on ${weekdayDay(chargeOn)}`,
    date: weekdayDay(chargeOn),
    when: inDays(daysLeft),
    per: trial ? 'after trial' : PER[cycle],
  };
}

/** "3 days before, 9:00 am". */
export function offsetText({ daysBefore, time }: ReminderOffset): string {
  const day = daysBefore === 0 ? 'Same day' : daysBefore === 1 ? '1 day before' : `${daysBefore} days before`;
  return `${day}, ${clockTime(time)}`;
}

/** The day before at this time or later reads "evening". */
const EVENING = '17:00';

/** The days that have a reminder, furthest first. The day before can count twice: by day and in the evening. */
function reminderDays(reminders: ReminderOffset[]): (number | 'evening')[] {
  const sorted = [...reminders].sort((a, b) => b.daysBefore - a.daysBefore || (a.time < b.time ? -1 : 1));
  return [...new Set(sorted.map((r) => (r.daysBefore === 1 && r.time >= EVENING ? 'evening' : r.daysBefore)))];
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** A row's value for its reminders: "3 days and evening before", "None". */
export function remindersText(reminders: ReminderOffset[]): string {
  const days = reminderDays(reminders);
  if (days.length === 0) return 'None';
  const before = days.filter((d) => d !== 0).map((d) => (d === 'evening' ? d : d === 1 ? '1 day' : `${d} days`));
  const parts = [...before.slice(0, -1), ...before.slice(-1).map((d) => `${d} before`), ...(days.includes(0) ? ['same day'] : [])];
  return capital(parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
}

/** The same with room for a full line: "3 days before, and the evening before". */
export function remindersLine(reminders: ReminderOffset[]): string {
  const days = reminderDays(reminders);
  if (days.length === 0) return 'None';
  if (days.length === 1 && days[0] === 0) return 'Same day';
  const parts = days.map((d) => (d === 'evening' ? 'the evening before' : d === 0 ? 'the same day' : d === 1 ? '1 day before' : `${d} days before`));
  return capital(parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`);
}
