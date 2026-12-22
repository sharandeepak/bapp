// Bank email types from .scratch/bank-email/spec.md ("Mail access interface", "Bank profiles and
// parsers") and SPEC.md section 5, bank email. Provider-neutral: no Gmail types or query syntax.
import type { Paise } from './ledger';

/** connected: bapp may read it. needs-reconnect: consent was lost; only a foreground connect fixes it. */
export type MailboxState = 'connected' | 'needs-reconnect' | 'removed';

/** A connected mailbox. Device only. Times are ISO 8601 UTC. */
export type Mailbox = { id: string; address: string; state: MailboxState; connectedAt: string };

/**
 * What a search asks for: any of `senders`, or any sender whose address ends in one of
 * `senderDomains` (`bank.in` matches `alerts@canarabank.bank.in`); a subject with any of
 * `subjectWords`; received at or after `receivedAfter`. Only a provider whose
 * `senderDomainSearch` is true is given `senderDomains`.
 */
export type MailQuery = { senders: string[]; senderDomains?: string[]; subjectWords: string[]; receivedAfter: string };

/** One email's sender address and the time the provider received it. No subject, no body. */
export type MailSender = { id: string; from: string; receivedAt: string };

/**
 * One email as plain text. `receivedAt` is when the provider received it, `sentAt` the sent-date
 * header (null when missing). Only the parser sees `subject` and `body`; neither is ever stored,
 * except as an unreadable alert's masked sample (`UnreadableSample`).
 */
export type MailMessage = { id: string; from: string; subject: string; body: string; receivedAt: string; sentAt: string | null };

/** The transaction date the email prints (`YYYY-MM-DD`, bank local time) and, when printed, the time (`HH:MM:SS`). */
export type PrintedTime = { date: string; time: string | null };

/** A debit alert's parsed fields. Each is optional except the amount. */
export type EmailDebit = {
  amount: Paise;
  accountLast4: string | null;
  payeeUpiId: string | null;
  payeeName: string | null;
  upiRef: string | null;
  printed: PrintedTime | null;
};

/**
 * SPEC.md section 5, bank email parsing: a debit; not a debit (credit, refund, OTP, statement,
 * offer); or unreadable (looks like a debit alert, but the amount is missing).
 */
export type BankEmailParse = { kind: 'debit'; debit: EmailDebit } | { kind: 'not-debit' } | { kind: 'unreadable' };

/** The parts of an email a parser reads. */
export type BankEmail = Pick<MailMessage, 'from' | 'subject' | 'body'>;

/**
 * A supported bank as data (spec "Bank profiles and parsers"): a stable id, display name, every
 * alert sender address (old and `.bank.in`), loose subject words, and a parse function only where
 * the shared extractor cannot read its template.
 */
export type BankProfile = {
  id: string;
  name: string;
  senders: readonly string[];
  /** Domains whose every sender is this bank's, for a bank whose alert address is not known. Used when the provider can search by domain. */
  senderDomains?: readonly string[];
  subjectWords: readonly string[];
  /** SPEC.md section 5, beta banks: no real sample has proved this profile. Its emails never place a payment by brand or open a card. */
  beta?: true;
  parse?: (email: BankEmail) => BankEmailParse;
  /**
   * Ticket 17: the sender names the Gmail app shows for this bank's alerts, when they do not hold
   * `name` (SBI for State Bank of India). Missing: `name` alone.
   */
  senderNames?: readonly string[];
};

/**
 * SPEC.md section 5, bank email privacy: the one part of an unreadable alert bapp keeps, for
 * "Share sample". The sender is the bank's address only; subject and body have every digit masked.
 */
export type UnreadableSample = { from: string; subject: string; body: string };

/**
 * Unreadable alerts of one bank. `count` is every alert counted; `seen` holds the newest message keys
 * (`<mailbox>/<message>`, no email text), so an email read again is not counted twice. `sample` is the
 * newest one, masked.
 */
export type UnreadableBank = { count: number; seen: string[]; sample: UnreadableSample };

/** Unreadable bank alerts per bank id. Device only (a setting), cleared by Reset app. */
export type UnreadableEmails = Record<string, UnreadableBank>;

/**
 * A bank on the spec's coverage table, supported or not: a stable id (the same as its profile's,
 * once it has one), its display name, the domains it sends from, and its known alert senders.
 */
export type DirectoryBank = { id: string; name: string; domains: readonly string[]; senders: readonly string[] };

/**
 * Alerts from one bank bapp cannot read yet (.scratch/bank-email/spec.md, "Finding banks with unknown
 * senders"), found by the daily discovery search from the sender alone: no body is read. `name` is
 * the bank's name, or its domain when the bank is not on the coverage table. `seen` holds the newest
 * message keys (`<mailbox>/<message>`), so an alert found again is counted once. `latest` is the
 * newest alert's ids: Share sample reads and masks that one email, only when tapped.
 */
export type UnsupportedBank = { name: string; count: number; seen: string[]; latest: { mailboxId: string; messageId: string; receivedAt: string } };

/** Unsupported-bank alerts per bank id, or per domain for a bank not on the table. Device only (a setting), cleared by Reset app. */
export type UnsupportedBanks = Record<string, UnsupportedBank>;
