// SPEC.md section 15: what the add and edit form may save.
import { isDay } from '@/lib/days';
import type { LocalDate, ReminderOffset, SubscriptionInput } from '@/types/subscriptions';

export type SubscriptionErrorCode = 'invalid' | 'not-found' | 'not-allowed';

/** A subscription rule was broken. `message` is written for the screen. */
export class SubscriptionError extends Error {
  constructor(
    readonly code: SubscriptionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SubscriptionError';
  }
}

export const NAME_LIMIT = 40;
export const REMINDER_LIMIT = 5;
export const REMINDER_DAYS_LIMIT = 30;

/** Throws `SubscriptionError('invalid')`. `savedOn`: the charge date already saved, which may be past. */
export function checkInput(input: SubscriptionInput, today: LocalDate, savedOn: LocalDate | null = null): void {
  const refuse = (message: string) => {
    throw new SubscriptionError('invalid', message);
  };
  const name = input.name.trim();
  if (name === '') refuse('Enter a name.');
  if (name.length > NAME_LIMIT) refuse(`Keep the name to ${NAME_LIMIT} characters.`);
  if (!Number.isSafeInteger(input.price) || input.price <= 0) refuse('Enter a price.');
  if (!isDay(input.nextChargeOn)) refuse(input.trial ? 'Pick the day the trial ends.' : 'Pick the next charge date.');
  if (input.nextChargeOn < today && input.nextChargeOn !== savedOn) refuse('Pick today or a later day.');
  if (input.reminders) checkReminders(input.reminders);
}

/** Throws `SubscriptionError('invalid')`. An empty list is allowed: no reminders. */
export function checkReminders(reminders: ReminderOffset[]): void {
  if (reminders.length > REMINDER_LIMIT) throw new SubscriptionError('invalid', `Set up to ${REMINDER_LIMIT} reminders.`);
  for (const { daysBefore, time } of reminders) {
    const valid = Number.isInteger(daysBefore) && daysBefore >= 0 && daysBefore <= REMINDER_DAYS_LIMIT && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
    if (!valid) throw new SubscriptionError('invalid', `Pick a time, and a day up to ${REMINDER_DAYS_LIMIT} days before.`);
  }
}
