import type { ReminderAnswer } from '@/types/subscriptions';

/** The category of a reminder, with its three buttons. */
export const REMINDER_CATEGORY = 'subscription-reminder';
export const KEEP_ACTION = 'keep';
export const CANCELLED_ACTION = 'cancelled';
export const TOMORROW_ACTION = 'tomorrow';

/** What a reminder carries, so a tap names its charge. */
export type ReminderData = { kind: typeof REMINDER_CATEGORY; subscriptionId: string; chargeOn: string };

/** expo-notifications' id for a tap on the notification itself. */
const OPEN_ACTION = 'expo.modules.notifications.actions.DEFAULT';
const ANSWERS: Record<string, ReminderAnswer['answer']> = { [KEEP_ACTION]: 'keep', [CANCELLED_ACTION]: 'cancelled', [TOMORROW_ACTION]: 'tomorrow', [OPEN_ACTION]: 'open' };

/** The subscription a notification's data names, or null for another notification. */
export function reminderOf(data: Record<string, unknown> | null | undefined): { subscriptionId: string; chargeOn: string } | null {
  if (!data || data.kind !== REMINDER_CATEGORY || typeof data.subscriptionId !== 'string' || typeof data.chargeOn !== 'string') return null;
  return { subscriptionId: data.subscriptionId, chargeOn: data.chargeOn };
}

/** The answer in a tap on a reminder. Null for another notification or an unknown button. */
export function reminderAnswer(actionIdentifier: string, data: Record<string, unknown> | null | undefined): ReminderAnswer | null {
  const reminder = reminderOf(data);
  const answer = Object.hasOwn(ANSWERS, actionIdentifier) ? ANSWERS[actionIdentifier] : undefined;
  return reminder && answer ? { ...reminder, answer } : null;
}

/**
 * Of these past reminders, those that never showed. `scheduled`: ids Android still holds (it drops
 * one when it shows it), so a past one there was lost to a force stop. `showing`: ids on the phone
 * now. `bootedAt`: a reminder from before the last start is lost, because Android clears alarms when
 * it turns off, unless it is showing. Null when the start time is not known.
 */
export function unfiredIds(reminders: { id: string; at: string }[], phone: { scheduled: string[]; showing: string[]; bootedAt: string | null }): string[] {
  const { scheduled, showing, bootedAt } = phone;
  return reminders.filter((r) => !showing.includes(r.id) && (scheduled.includes(r.id) || (bootedAt !== null && r.at < bootedAt))).map((r) => r.id);
}
