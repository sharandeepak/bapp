import type { Mailbox, MailMessage, MailQuery } from '@/types/mail';

import { MailboxNotConnectedError, MailRateLimitError, type MailAuthorization, type MailRead, type MailRepository, type MailSearch } from './index';

/** What one search or read costs. Gmail's numbers: messages.list 5 units, messages.get with the full body 60. */
export const SEARCH_UNITS = 5;
export const READ_UNITS = 60;

/** One call the fake mailbox answered, for tests that check what bapp asked for. */
export type MailCall =
  | { kind: 'search'; mailboxId: string; query: MailQuery; units: number }
  | { kind: 'read'; mailboxId: string; messageId: string; units: number };

const addressOf = (from: string) => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();

/**
 * Fake mailboxes for tests and web. `deliver` adds an email. Search matches any sender address,
 * a subject with any subject word (case ignored), and received at or after `receivedAfter`, newest
 * first. It records every call with its units, and can be told to lose consent or rate-limit.
 */
export class MemoryMailRepository implements MailRepository {
  readonly unitsPerMinute = 6000;
  readonly calls: MailCall[] = [];
  private readonly mailboxes: Mailbox[];
  private readonly messages = new Map<string, MailMessage[]>();
  private limited = 0;

  constructor(
    mailboxes: Mailbox[] = [],
    private readonly now: () => string = () => new Date().toISOString(),
  ) {
    this.mailboxes = mailboxes.map((m) => ({ ...m }));
  }

  async listMailboxes(): Promise<Mailbox[]> {
    return this.mailboxes.map((m) => ({ ...m }));
  }

  async connect(): Promise<Mailbox> {
    const n = this.mailboxes.length + 1;
    const mailbox: Mailbox = { id: `mb${n}`, address: `mailbox${n}@example.com`, state: 'connected', connectedAt: this.now() };
    this.mailboxes.push(mailbox);
    return { ...mailbox };
  }

  async disconnect(mailboxId: string): Promise<void> {
    const mailbox = this.mailboxes.find((m) => m.id === mailboxId);
    if (mailbox) mailbox.state = 'removed';
  }

  async disconnectAll(): Promise<void> {
    this.mailboxes.length = 0;
  }

  async authorize(mailboxId: string): Promise<MailAuthorization> {
    return this.mailboxes.find((m) => m.id === mailboxId)?.state === 'connected' ? 'ready' : 'needs-reconnect';
  }

  async search(mailboxId: string, query: MailQuery): Promise<MailSearch> {
    this.check(mailboxId);
    this.calls.push({ kind: 'search', mailboxId, query: { ...query, senders: [...query.senders], subjectWords: [...query.subjectWords] }, units: SEARCH_UNITS });
    const senders = new Set(query.senders.map((s) => s.toLowerCase()));
    const words = query.subjectWords.map((w) => w.toLowerCase());
    const messageIds = (this.messages.get(mailboxId) ?? [])
      .filter((m) => senders.has(addressOf(m.from)))
      .filter((m) => words.length === 0 || words.some((w) => m.subject.toLowerCase().includes(w)))
      .filter((m) => m.receivedAt >= query.receivedAfter)
      .sort((a, b) => (a.receivedAt > b.receivedAt ? -1 : a.receivedAt < b.receivedAt ? 1 : 0))
      .map((m) => m.id);
    return { messageIds, units: SEARCH_UNITS };
  }

  async read(mailboxId: string, messageId: string): Promise<MailRead> {
    this.check(mailboxId);
    const message = (this.messages.get(mailboxId) ?? []).find((m) => m.id === messageId);
    if (!message) throw new Error(`Message ${messageId} not found`);
    this.calls.push({ kind: 'read', mailboxId, messageId, units: READ_UNITS });
    return { message: { ...message }, units: READ_UNITS };
  }

  deliver(mailboxId: string, message: MailMessage): void {
    this.messages.set(mailboxId, [...(this.messages.get(mailboxId) ?? []).filter((m) => m.id !== message.id), { ...message }]);
  }

  /** Consent was revoked: the mailbox needs reconnecting. */
  loseConsent(mailboxId: string): void {
    const mailbox = this.mailboxes.find((m) => m.id === mailboxId);
    if (mailbox) mailbox.state = 'needs-reconnect';
  }

  /** The next `count` searches or reads throw `MailRateLimitError`. */
  rateLimit(count = 1): void {
    this.limited = count;
  }

  private check(mailboxId: string): void {
    if (this.mailboxes.find((m) => m.id === mailboxId)?.state !== 'connected') throw new MailboxNotConnectedError(mailboxId);
    if (this.limited > 0) {
      this.limited -= 1;
      throw new MailRateLimitError();
    }
  }
}
