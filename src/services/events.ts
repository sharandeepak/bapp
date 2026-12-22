// In-process change feed. Services emit after a successful write; hooks subscribe and re-read,
// so a payment confirmed by SMS updates Home without the screen knowing who wrote it.
import type { Entry } from '@/types/ledger';

export type AppEvent =
  /** Entries were added or changed in these wallets. */
  | { type: 'entries-changed'; walletIds: string[] }
  /** A wallet was created, edited, archived, restored or reordered. */
  | { type: 'wallets-changed' }
  /** A pending payment was confirmed by a bank SMS (SPEC.md section 5: toast and success haptic). */
  | { type: 'payment-confirmed'; entry: Entry }
  /** Bank SMS waiting in To review changed. */
  | { type: 'review-changed' }
  /** Tracked accounts changed: an account was seen for the first time, picked, tracked or ignored. */
  | { type: 'accounts-changed' }
  /** A mailbox was connected, reconnected or removed, or lost consent (SPEC.md section 5, connected mailboxes). */
  | { type: 'mailboxes-changed' }
  /** A subscription, or what this phone holds for one, was added or changed. */
  | { type: 'subscriptions-changed' }
  /** A subscription was saved, but its reminders or calendar events could not be set. Catch-up tries again. */
  | { type: 'reminders-failed'; error: Error };

type Listener = (event: AppEvent) => void;

export class AppEvents {
  private readonly listeners = new Set<Listener>();

  emit(event: AppEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  /** Returns the unsubscribe function. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
