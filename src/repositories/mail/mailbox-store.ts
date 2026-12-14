import type { Mailbox } from '@/types/mail';

/**
 * Where the Gmail implementation keeps the connected mailboxes (id, address, state, connected at).
 * Device only. Holds no token: the phone's Google authorization client keeps those.
 */
export interface MailboxStore {
  load(): Promise<Mailbox[]>;
  save(mailboxes: Mailbox[]): Promise<void>;
}

/** For tests. */
export class MemoryMailboxStore implements MailboxStore {
  private mailboxes: Mailbox[];

  constructor(mailboxes: Mailbox[] = []) {
    this.mailboxes = mailboxes.map((m) => ({ ...m }));
  }

  async load(): Promise<Mailbox[]> {
    return this.mailboxes.map((m) => ({ ...m }));
  }

  async save(mailboxes: Mailbox[]): Promise<void> {
    this.mailboxes = mailboxes.map((m) => ({ ...m }));
  }
}
