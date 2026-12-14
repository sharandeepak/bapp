// .scratch/bank-email/spec.md, bank profiles: each supported bank is data. Adding a bank is adding
// one profile here, with masked sample rows in bank-email-parse.test.ts. Profiles ship through EAS Update.
import type { BankProfile } from '@/types/mail';

/**
 * HDFC Bank. The template (date only, account last four, 12-digit UPI reference, masked VPA and
 * name) is read by the shared extractor. Its test rows are built from that template, not from
 * real emails: real masked samples must replace them before HDFC counts as supported.
 */
export const HDFC: BankProfile = {
  id: 'hdfc',
  name: 'HDFC Bank',
  senders: ['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net'],
  subjectWords: ['UPI', 'txn', 'debited', 'transaction'],
};

/** Every bank profile, in NPCI UPI volume order. A fetch searches these banks' senders. */
export const BANK_PROFILES: readonly BankProfile[] = [HDFC];
