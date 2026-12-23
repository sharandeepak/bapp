import type { Mailbox, MailMessage, MailQuery, MailSender } from '@/types/mail';

/** The provider asked bapp to slow down. The fetch policy backs off (ticket 08). */
export class MailRateLimitError extends Error {
  constructor() {
    super('The mail provider asked bapp to slow down.');
    this.name = 'MailRateLimitError';
  }
}

/** A search or read on a mailbox that is not connected. */
export class MailboxNotConnectedError extends Error {
  constructor(readonly mailboxId: string) {
    super('This mailbox is not connected.');
    this.name = 'MailboxNotConnectedError';
  }
}

/** The email was deleted between the search and the read. */
export class MailMessageGoneError extends Error {
  constructor() {
    super('That email is no longer in the mailbox.');
    this.name = 'MailMessageGoneError';
  }
}

/** You closed Google's account picker or consent screen. Nothing changed. */
export class MailConnectCancelledError extends Error {
  constructor() {
    super('Gmail was not connected.');
    this.name = 'MailConnectCancelledError';
  }
}

/**
 * Message ids, each once, and the units the search cost. `byDomain`: the ids only a `senderDomains`
 * term found. A provider may match a domain loosely, so check their sender before reading them.
 */
export type MailSearch = { messageIds: string[]; byDomain: string[]; units: number };
/** One message as plain text, and the units the read cost. */
export type MailRead = { message: MailMessage; units: number };
/** One message's sender and received time only, and the units the read cost. */
export type MailSenderRead = { sender: MailSender; units: number };
/** `needs-reconnect`: consent is needed again. Only a foreground `connect` can ask for it. */
export type MailAuthorization = 'ready' | 'needs-reconnect';

/**
 * Mail access (.scratch/bank-email/spec.md, "Mail access interface"): connected mailboxes, consent,
 * search and reading one email as plain text. Provider-neutral: no provider types or query syntax
 * leave this folder. Each call reports the units it cost, so the fetch policy can count them.
 */
export interface MailRepository {
  /** The provider's per-minute unit limit per mailbox, so the fetch policy holds no provider numbers. */
  readonly unitsPerMinute: number;
  /** Whether a search's `senderDomains` works on this provider. When false, mail sync never passes them. */
  readonly senderDomainSearch: boolean;
  /** Every mailbox bapp has connected, in connect order, with its state. */
  listMailboxes(): Promise<Mailbox[]>;
  /**
   * Foreground only: shows the provider's account picker and consent screen and returns the
   * mailbox, connected. An account already listed keeps its id. Throws `MailConnectCancelledError`.
   */
  connect(): Promise<Mailbox>;
  /**
   * Foreground only: asks consent again for a disconnected mailbox's own account. It keeps its
   * connection time. Throws `MailConnectCancelledError`, or when another account is picked.
   */
  reconnect(mailboxId: string): Promise<Mailbox>;
  /** Revokes bapp's access and marks the mailbox removed. */
  disconnect(mailboxId: string): Promise<void>;
  /** Reset app: revokes bapp's access to every mailbox and forgets them all. */
  disconnectAll(): Promise<void>;
  /** Authorizes without UI. Never shows UI: lost consent marks the mailbox `needs-reconnect` and says so. */
  authorize(mailboxId: string): Promise<MailAuthorization>;
  /** Throws `MailRateLimitError` or `MailboxNotConnectedError` (consent lost marks the mailbox `needs-reconnect`). */
  search(mailboxId: string, query: MailQuery): Promise<MailSearch>;
  /** Throws `MailRateLimitError` or `MailboxNotConnectedError`, or `MailMessageGoneError` when the message was deleted. */
  read(mailboxId: string, messageId: string): Promise<MailRead>;
  /**
   * The sender address and received time of one message, without its subject or body: how a bank
   * bapp cannot read is counted. Throws as `read` does.
   */
  readSender(mailboxId: string, messageId: string): Promise<MailSenderRead>;
  /** Fake mailboxes only (web, tests): the "Simulate bank email" dev panel drops an email here. */
  deliver?(mailboxId: string, message: MailMessage): void;
  /** Development builds on a fake mailbox only: a made-up month of bank emails. `search` never returns them. */
  sampleMonth?(now: string): MailMessage[];
}
