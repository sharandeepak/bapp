// The words of a reminder and of a calendar event (SPEC.md section 15).
import { daysBetween } from '@/lib/days';
import { shortDay } from '@/lib/labels';
import { formatINR } from '@/lib/money';
import { dayKeyOf } from '@/lib/period';
import type { BillingCycle, ChargeEvent, LocalDate, PlannedReminder, ReminderOffset, Subscription } from '@/types/subscriptions';

import { UPI_APP_NAMES } from './payment-service';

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
