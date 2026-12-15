import type { AccountKey } from '@/types/accounts';
import type { PermissionState } from '@/types/device';

/** What you tapped on a "New account found" notification. */
export type AccountAnswer = AccountKey & { state: 'tracked' | 'ignored' };

/** The words of one notification. bapp writes them; the phone shows them. */
export type NotificationText = { title: string; body: string };

/**
 * Notifications bapp posts on the phone (SPEC.md section 10, `POST_NOTIFICATIONS`): the new-account
 * question ("New account found: HDFC Bank XX5678. Track its debits?") with Track and Ignore, and
 * "Gmail disconnected" when a mailbox loses consent. Posting needs the notification permission on
 * Android 13 and later.
 */
export interface PhoneNotificationsRepository {
  /** `unavailable` where bapp cannot post (web). */
  permission(): Promise<PermissionState>;
  /** Shows Android's prompt, when Android still allows it, and returns the answer. */
  requestPermission(): Promise<PermissionState>;
  /** Posts the question for `account` with Track and Ignore. A question already posted for it is replaced. */
  postAccountQuestion(account: AccountKey, text: NotificationText): Promise<void>;
  /** Removes the question for `account` from the phone, if it is there. */
  dismissAccountQuestion(account: AccountKey): Promise<void>;
  /** Posts "Gmail disconnected" for a mailbox. One already posted for it is replaced. Tapping it opens bapp. */
  postMailboxDisconnected(mailboxId: string, text: NotificationText): Promise<void>;
  /** Removes the "Gmail disconnected" notification for a mailbox, if it is there. */
  dismissMailboxDisconnected(mailboxId: string): Promise<void>;
  /**
   * Calls `listener` for each Track or Ignore tapped. A tap that opened bapp from closed arrives
   * right after subscribing. Returns the unsubscribe function.
   */
  onAccountAnswer(listener: (answer: AccountAnswer) => void): () => void;
}
