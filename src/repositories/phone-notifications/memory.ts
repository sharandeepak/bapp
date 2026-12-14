import type { AccountKey } from '@/types/accounts';
import type { PermissionState } from '@/types/device';

import type { AccountAnswer, NotificationText, PhoneNotificationsRepository } from './index';

const keyOf = (a: AccountKey) => `${a.bankId}:${a.last4}`;

/**
 * Phone notifications for tests, and for web, where bapp cannot post (`unavailable`). Keeps what is
 * on the phone; `requestPermission` answers with `onRequest` the first time Android would ask.
 */
export class MemoryPhoneNotificationsRepository implements PhoneNotificationsRepository {
  /** Notifications on the phone now: questions by account key, disconnected mailboxes as `mailbox:<id>`. */
  readonly shown = new Map<string, NotificationText>();
  /** Every notification posted, as `bank:last4` or `mailbox:<id>`, repeats included. */
  readonly posted: string[] = [];
  /** How many times Android's prompt was shown. */
  requests = 0;
  private readonly listeners = new Set<(answer: AccountAnswer) => void>();

  constructor(
    private state: PermissionState = 'undetermined',
    private readonly onRequest: PermissionState = 'granted',
  ) {}

  async permission(): Promise<PermissionState> {
    return this.state;
  }

  async requestPermission(): Promise<PermissionState> {
    if (this.state !== 'undetermined') return this.state;
    this.requests += 1;
    this.state = this.onRequest;
    return this.state;
  }

  async postAccountQuestion(account: AccountKey, text: NotificationText): Promise<void> {
    if (this.state !== 'granted') throw new Error('Notifications are not allowed');
    this.shown.set(keyOf(account), text);
    this.posted.push(keyOf(account));
  }

  async dismissAccountQuestion(account: AccountKey): Promise<void> {
    this.shown.delete(keyOf(account));
  }

  async postMailboxDisconnected(mailboxId: string, text: NotificationText): Promise<void> {
    if (this.state !== 'granted') throw new Error('Notifications are not allowed');
    this.shown.set(`mailbox:${mailboxId}`, text);
    this.posted.push(`mailbox:${mailboxId}`);
  }

  async dismissMailboxDisconnected(mailboxId: string): Promise<void> {
    this.shown.delete(`mailbox:${mailboxId}`);
  }

  onAccountAnswer(listener: (answer: AccountAnswer) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Stands in for a tap on Track or Ignore. */
  tap(answer: AccountAnswer): void {
    for (const listener of this.listeners) listener(answer);
  }
}
