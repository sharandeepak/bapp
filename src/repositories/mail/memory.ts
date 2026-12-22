import type { Mailbox, MailMessage, MailQuery } from '@/types/mail';

import { MailboxNotConnectedError, MailConnectCancelledError, MailMessageGoneError, MailRateLimitError, type MailAuthorization, type MailRead, type MailRepository, type MailSearch, type MailSenderRead } from './index';

/** What one search or read costs. Gmail's numbers: messages.list 5 units, messages.get with the full body 60, with headers only 20. */
export const SEARCH_UNITS = 5;
export const READ_UNITS = 60;
export const SENDER_UNITS = 20;

/** One call the fake mailbox answered, for tests that check what bapp asked for. */
export type MailCall =
  | { kind: 'search'; mailboxId: string; query: MailQuery; units: number }
  | { kind: 'read'; mailboxId: string; messageId: string; units: number }
  | { kind: 'sender'; mailboxId: string; messageId: string; units: number };

const addressOf = (from: string) => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();
const domainOf = (address: string) => address.split('@')[1] ?? '';
const underDomain = (address: string, domain: string) => {
  const d = domainOf(address);
  return d !== '' && (d === domain || d.endsWith(`.${domain}`));
};

/**
 * Fake mailboxes for tests and web. `deliver` adds an email. Search matches any sender address or
 * any address under a sender domain, a subject with any subject word (case ignored), and received at or after `receivedAfter`, newest
 * first. It records every call with its units, and can be told to lose consent or rate-limit.
 */
export class MemoryMailRepository implements MailRepository {
  readonly unitsPerMinute = 6000;
  readonly senderDomainSearch = true;
  readonly calls: MailCall[] = [];
  private readonly mailboxes: Mailbox[];
  private readonly messages = new Map<string, MailMessage[]>();
  private limited = 0;
  /** Mailboxes whose consent was revoked at the provider; bapp learns it at the next authorize, search or read. */
  private readonly revoked = new Set<string>();
  private cancelNext = false;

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
    if (this.cancelNext) {
      this.cancelNext = false;
      throw new MailConnectCancelledError();
    }
    const n = this.mailboxes.length + 1;
    const mailbox: Mailbox = { id: `mb${n}`, address: `mailbox${n}@example.com`, state: 'connected', connectedAt: this.now() };
    this.mailboxes.push(mailbox);
    return { ...mailbox };
  }

  async reconnect(mailboxId: string): Promise<Mailbox> {
    const mailbox = this.mailboxes.find((m) => m.id === mailboxId);
    if (!mailbox) throw new MailboxNotConnectedError(mailboxId);
    if (this.cancelNext) {
      this.cancelNext = false;
      throw new MailConnectCancelledError();
    }
    this.revoked.delete(mailboxId);
    if (mailbox.state === 'removed') mailbox.connectedAt = this.now();
    mailbox.state = 'connected';
    return { ...mailbox };
  }

  async disconnect(mailboxId: string): Promise<void> {
    const mailbox = this.mailboxes.find((m) => m.id === mailboxId);
    if (mailbox) mailbox.state = 'removed';
  }

  async disconnectAll(): Promise<void> {
    this.mailboxes.length = 0;
    // Ids restart at mb1, so nothing of a forgotten mailbox may carry over to a new one.
    this.revoked.clear();
    this.messages.clear();
  }

  async authorize(mailboxId: string): Promise<MailAuthorization> {
    this.noticeRevoked(mailboxId);
    return this.mailboxes.find((m) => m.id === mailboxId)?.state === 'connected' ? 'ready' : 'needs-reconnect';
  }

  async search(mailboxId: string, query: MailQuery): Promise<MailSearch> {
    this.check(mailboxId);
    this.calls.push({
      kind: 'search',
      mailboxId,
      query: { ...query, senders: [...query.senders], ...(query.senderDomains ? { senderDomains: [...query.senderDomains] } : {}), subjectWords: [...query.subjectWords] },
      units: SEARCH_UNITS,
    });
    const senders = new Set(query.senders.map((s) => s.toLowerCase()));
    const domains = (query.senderDomains ?? []).map((d) => d.toLowerCase());
    const words = query.subjectWords.map((w) => w.toLowerCase());
    const found = (this.messages.get(mailboxId) ?? [])
      .filter((m) => senders.has(addressOf(m.from)) || domains.some((d) => underDomain(addressOf(m.from), d)))
      .filter((m) => words.length === 0 || words.some((w) => m.subject.toLowerCase().includes(w)))
      .filter((m) => m.receivedAt >= query.receivedAfter)
      .sort((a, b) => (a.receivedAt > b.receivedAt ? -1 : a.receivedAt < b.receivedAt ? 1 : 0));
    return { messageIds: found.map((m) => m.id), byDomain: found.filter((m) => !senders.has(addressOf(m.from))).map((m) => m.id), units: SEARCH_UNITS };
  }

  async read(mailboxId: string, messageId: string): Promise<MailRead> {
    this.check(mailboxId);
    const message = (this.messages.get(mailboxId) ?? []).find((m) => m.id === messageId);
    if (!message) throw new Error(`Message ${messageId} not found`);
    this.calls.push({ kind: 'read', mailboxId, messageId, units: READ_UNITS });
    return { message: { ...message }, units: READ_UNITS };
  }

  async readSender(mailboxId: string, messageId: string): Promise<MailSenderRead> {
    this.check(mailboxId);
    const message = (this.messages.get(mailboxId) ?? []).find((m) => m.id === messageId);
    if (!message) throw new MailMessageGoneError();
    this.calls.push({ kind: 'sender', mailboxId, messageId, units: SENDER_UNITS });
    return { sender: { id: message.id, from: message.from, receivedAt: message.receivedAt }, units: SENDER_UNITS };
  }

  deliver(mailboxId: string, message: MailMessage): void {
    this.messages.set(mailboxId, [...(this.messages.get(mailboxId) ?? []).filter((m) => m.id !== message.id), { ...message }]);
  }

  /**
   * Consent was revoked at the provider (myaccount.google.com). The mailbox still lists as connected
   * until the next authorize, search or read finds out and marks it `needs-reconnect`, as Gmail does.
   */
  loseConsent(mailboxId: string): void {
    this.revoked.add(mailboxId);
  }

  /** The next `connect` or `reconnect` is closed at the consent screen. */
  cancelNextConnect(): void {
    this.cancelNext = true;
  }

  /** The next `count` searches or reads throw `MailRateLimitError`. */
  rateLimit(count = 1): void {
    this.limited = count;
  }

  private noticeRevoked(mailboxId: string): void {
    const mailbox = this.mailboxes.find((m) => m.id === mailboxId);
    if (mailbox?.state === 'connected' && this.revoked.has(mailboxId)) mailbox.state = 'needs-reconnect';
  }

  private check(mailboxId: string): void {
    this.noticeRevoked(mailboxId);
    if (this.mailboxes.find((m) => m.id === mailboxId)?.state !== 'connected') throw new MailboxNotConnectedError(mailboxId);
    if (this.limited > 0) {
      this.limited -= 1;
      throw new MailRateLimitError();
    }
  }
}
