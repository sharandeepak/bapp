// Bank email types from .scratch/bank-email/spec.md ("Mail access interface", "Bank profiles and
// parsers") and SPEC.md section 5, bank email. Provider-neutral: no Gmail types or query syntax.
import type { Paise } from './ledger';

/** connected: bapp may read it. needs-reconnect: consent was lost; only a foreground connect fixes it. */
export type MailboxState = 'connected' | 'needs-reconnect' | 'removed';

/** A connected mailbox. Device only. Times are ISO 8601 UTC. */
export type Mailbox = { id: string; address: string; state: MailboxState; connectedAt: string };

/** What a search asks for: any of `senders`, a subject with any of `subjectWords`, received at or after `receivedAfter`. */
export type MailQuery = { senders: string[]; subjectWords: string[]; receivedAfter: string };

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
  subjectWords: readonly string[];
  parse?: (email: BankEmail) => BankEmailParse;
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
