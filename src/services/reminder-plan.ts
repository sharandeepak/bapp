// SPEC.md section 15: which reminders are due before a charge.
import { addDays, atTime } from '@/lib/days';
import { dayKeyOf } from '@/lib/period';
import type { Settings } from '@/types/settings';
import type { PlannedReminder, Subscription } from '@/types/subscriptions';

import { upcomingCharges, type UpcomingCharge } from './subscription-dates';

/** After the first reminder, one comes each morning until you answer. */
const REPEAT_TIME = '09:00';

/**
 * The reminders still to come at `now` for the next two charges, each planned on its own: a charge
 * whose reminders are over or answered never leaves the one after it without any (ADR 0003). When
 * both have one at the same time (a weekly plan reminded over a week ahead), only the nearer charge
 * reminds: the phone holds one reminder for a time, and the later one would replace it.
 */
export function planReminders(subscription: Subscription, settings: Pick<Settings, 'alarmThreshold'>, now: string): PlannedReminder[] {
  if (!subscription.remindersOn) return [];
  return upcomingCharges(subscription, dayKeyOf(now))
    // "Keep it" also covers any charge before the one it answered (a weekly plan reminded over a week ahead).
    .filter((charge) => subscription.keptChargeOn === null || charge.on > subscription.keptChargeOn)
    .flatMap((charge) => remindersFor(charge, subscription, settings))
    .filter((reminder, i, all) => reminder.at > now && all.findIndex((r) => r.at === reminder.at) === i);
}

function remindersFor(charge: UpcomingCharge, { reminders, price }: Subscription, { alarmThreshold }: Pick<Settings, 'alarmThreshold'>): PlannedReminder[] {
  if (reminders.length === 0) return [];
  const planned = new Map<string, 'offset' | 'repeat'>();
  for (const { daysBefore, time } of reminders) planned.set(atTime(addDays(charge.on, -daysBefore), time), 'offset');
  const taken = new Set(reminders.map((r) => r.daysBefore));
  for (let before = Math.max(...taken) - 1; before >= 1; before--) {
    if (!taken.has(before)) planned.set(atTime(addDays(charge.on, -before), REPEAT_TIME), 'repeat');
  }
  const rings = charge.trialEnd || price >= alarmThreshold;
  return [...planned]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([at, kind], i, all) => {
      const final = i === all.length - 1;
      return { chargeOn: charge.on, at, kind, final, alarm: final && rings };
    });
}
