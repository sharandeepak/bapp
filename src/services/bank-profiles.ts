// .scratch/bank-email/spec.md, bank profiles: each bank whose emails bapp reads is data. Adding a bank
// is adding one profile here, with masked sample rows in bank-email-parse.test.ts. Profiles ship
// through EAS Update.
//
// SPEC.md section 5, beta banks: a `beta` profile has an unconfirmed sender and no real sample yet. Its
// emails confirm payments you started in bapp; an outside payment waits in To review
// (`isBetaEmail`). To move a bank out of beta: replace its rows in bank-email-parse.test.ts with
// a real masked sample, confirm its sender, then drop `beta`.
import type { BankProfile } from '@/types/mail';
import type { SignalOrigin } from '@/types/payments';
import type { SignalSource } from '@/types/signals';

import { BANK_DIRECTORY } from './bank-directory';

/**
 * HDFC Bank. The template (date only, account last four, 12-digit UPI reference, masked VPA and
 * name) is read by the shared extractor. Its test rows are built from that template, not from
 * real emails: real masked samples must still replace them.
 */
export const HDFC: BankProfile = {
  id: 'hdfc',
  name: 'HDFC Bank',
  senders: ['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net'],
  subjectWords: ['UPI', 'txn', 'debited', 'transaction'],
};

/** Subject words for a bank whose alert subject is not known yet. */
const BETA_SUBJECT_WORDS = [...HDFC.subjectWords, 'debit'];

/**
 * A beta bank, with the alert addresses the bank directory lists. A bank with none is matched by
 * its official domain instead, so any debit alert it sends is read.
 */
function beta(id: string, name: string, senderNames: readonly string[] = [name]): BankProfile {
  const bank = BANK_DIRECTORY.find((b) => b.id === id);
  if (!bank) throw new Error(`No bank ${id} in the bank directory`);
  return { id, name, senders: bank.senders, ...(bank.senders.length === 0 ? { senderDomains: bank.domains } : {}), subjectWords: BETA_SUBJECT_WORDS, senderNames, beta: true };
}

/** Every bank profile, in NPCI UPI volume order (as `BANKS`). A fetch searches these banks' senders. */
export const BANK_PROFILES: readonly BankProfile[] = [
  beta('sbi', 'SBI', ['SBI', 'State Bank of India']),
  beta('bob', 'Bank of Baroda'),
  HDFC,
  beta('union', 'Union Bank'),
  beta('pnb', 'PNB', ['PNB', 'Punjab National Bank']),
  beta('canara', 'Canara Bank'),
  // Not "Kotak" alone: it is also a surname.
  beta('kotak', 'Kotak', ['Kotak Bank', 'Kotak Mahindra Bank']),
  beta('axis', 'Axis Bank'),
  beta('indian', 'Indian Bank'),
  beta('icici', 'ICICI Bank'),
  beta('boi', 'Bank of India'),
  beta('idfc', 'IDFC FIRST'),
  beta('indusind', 'IndusInd', ['IndusInd', 'IndusInd Bank']),
  beta('yes', 'YES Bank'),
  beta('federal', 'Federal Bank'),
];

const BETA_IDS = new Set(BANK_PROFILES.filter((p) => p.beta).map((p) => p.id));

/** True for an email from a beta bank. The same bank's SMS is not in beta. */
export function isBetaEmail(signal: Pick<SignalOrigin, 'bankId'> & { source: SignalSource }): boolean {
  return signal.source === 'email' && signal.bankId !== null && BETA_IDS.has(signal.bankId);
}
