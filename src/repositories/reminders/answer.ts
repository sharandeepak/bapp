import type { ReminderAnswer } from '@/types/subscriptions';

/** The category of a reminder, with its three buttons. expo-notifications does not allow `-` or `:` in it. */
export const REMINDER_CATEGORY = 'subscription_reminder';
/** The last reminder before a charge: none comes after it, so it has no "Remind me tomorrow". */
export const FINAL_CATEGORY = 'subscription_final_reminder';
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

/**
 * A notification's data. expo-notifications gives a background task Android's own content, where the
 * data is JSON text in `dataString`; everywhere else it is already in `data`.
 */
export function notificationData(content: { data?: Record<string, unknown> | null }): Record<string, unknown> | null {
  if (content.data) return content.data;
  const { dataString } = content as { dataString?: unknown };
  if (typeof dataString !== 'string') return null;
  try {
    const data: unknown = JSON.parse(dataString);
    return typeof data === 'object' ? (data as Record<string, unknown> | null) : null;
  } catch {
    return null;
  }
}

/** The answer in a tap on a reminder. Null for another notification or an unknown button. */
export function reminderAnswer(actionIdentifier: string, data: Record<string, unknown> | null | undefined): ReminderAnswer | null {
  const reminder = reminderOf(data);
  const answer = Object.hasOwn(ANSWERS, actionIdentifier) ? ANSWERS[actionIdentifier] : undefined;
  return reminder && answer ? { ...reminder, answer } : null;
}

/**
 * Of these past reminders, those that never showed. `allowed`: bapp may post notifications now;
 * while it may not, Android drops each one as it comes due. `scheduled`: ids Android still holds (it drops
 * one when it shows it), so a past one there was lost to a force stop. `showing`: ids on the phone
 * now. `bootedAt`: a reminder from before the last start is lost, because Android clears alarms when
 * it turns off, unless it is showing. Null when the start time is not known.
 */
export function unfiredIds(reminders: { id: string; at: string }[], phone: { allowed: boolean; scheduled: string[]; showing: string[]; bootedAt: string | null }): string[] {
  const { allowed, scheduled, showing, bootedAt } = phone;
  return reminders.filter((r) => !showing.includes(r.id) && (!allowed || scheduled.includes(r.id) || (bootedAt !== null && r.at < bootedAt))).map((r) => r.id);
}
