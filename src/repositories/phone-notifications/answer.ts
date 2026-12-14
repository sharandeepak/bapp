import type { AccountAnswer } from './index';

/** The category of the new-account notification, with its Track and Ignore buttons. */
export const ACCOUNT_QUESTION_CATEGORY = 'new-account';
/** Button ids on the new-account notification. */
export const TRACK_ACTION = 'track';
export const IGNORE_ACTION = 'ignore';

/** What the new-account notification carries, so a tap names its account. */
export type AccountQuestionData = { kind: typeof ACCOUNT_QUESTION_CATEGORY; bankId: string; last4: string };

/** The notification id for one account's question, so a second post replaces the first. */
export const accountQuestionId = (account: { bankId: string; last4: string }) => `new-account-${account.bankId}-${account.last4}`;

/**
 * The answer in a tap on a notification: Track or Ignore on a new-account question. Null for a tap
 * on the notification itself, another button, or another notification.
 */
export function answerFromTap(actionIdentifier: string, data: Record<string, unknown> | null | undefined): AccountAnswer | null {
  if (!data || data.kind !== ACCOUNT_QUESTION_CATEGORY || typeof data.bankId !== 'string' || typeof data.last4 !== 'string') return null;
  const state = actionIdentifier === TRACK_ACTION ? 'tracked' : actionIdentifier === IGNORE_ACTION ? 'ignored' : null;
  return state ? { bankId: data.bankId, last4: data.last4, state } : null;
}
