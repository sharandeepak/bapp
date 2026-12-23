// .scratch/bank-email/spec.md, signal identity: one bank email debit in the shape every source returns.
import type { BankEmail, BankEmailParse, BankProfile, EmailDebit, MailMessage } from '@/types/mail';
import type { ReadSignal } from '@/types/signals';

import { emailSignalTime, parseBankEmail } from './bank-email-parse';

/** Namespaced by mailbox and message, so it never clashes with an SMS or notification id. */
export const emailSignalId = (mailboxId: string, messageId: string) => `e-${mailboxId}-${messageId}`;

export function emailDebitSignal(mailboxId: string, bank: BankProfile, message: MailMessage, debit: EmailDebit): ReadSignal {
  return {
    id: emailSignalId(mailboxId, message.id),
    source: 'email',
    app: null,
    sender: bank.name,
    receivedAt: emailSignalTime(debit.printed, message.sentAt, message.receivedAt),
    amount: debit.amount,
    payeeUpiId: debit.payeeUpiId,
    payeeName: debit.payeeName,
    upiRef: debit.upiRef,
    bankId: bank.id,
    accountLast4: debit.accountLast4,
    mailboxId,
    messageId: message.id,
  };
}

/**
 * SPEC.md section 5, bank email privacy: a bank parse function that throws is an unreadable alert.
 * Its error is dropped, never rethrown or logged, because a parser's message can quote the email.
 */
export function parseBankEmailSafely(bank: BankProfile, message: BankEmail): BankEmailParse {
  try {
    return parseBankEmail(bank, message);
  } catch {
    return { kind: 'unreadable' };
  }
}
