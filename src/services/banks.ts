// SPEC.md section 5, tracked accounts: a bank's stable id and name, and the SMS sender headers it
// uses, so an SMS and a bank email from one account name the same tracked account. Bank email
// profiles (bank-profiles.ts) use the same ids. Headers are from public alert samples, unconfirmed.

export type BankIdentity = { id: string; name: string; smsHeaders: readonly string[] };

/** NPCI UPI volume order, as in .scratch/bank-email/spec.md, bank coverage. */
export const BANKS: readonly BankIdentity[] = [
  { id: 'sbi', name: 'SBI', smsHeaders: ['SBIUPI', 'SBIINB', 'SBIPSG', 'CBSSBI', 'ATMSBI'] },
  { id: 'bob', name: 'Bank of Baroda', smsHeaders: ['BOBTXN', 'BOBSMS', 'BOBCRD'] },
  { id: 'hdfc', name: 'HDFC Bank', smsHeaders: ['HDFCBK', 'HDFCBN'] },
  { id: 'union', name: 'Union Bank', smsHeaders: ['UNIONB', 'UBOI'] },
  { id: 'pnb', name: 'PNB', smsHeaders: ['PNBSMS', 'PUNBNK'] },
  { id: 'canara', name: 'Canara Bank', smsHeaders: ['CANBNK'] },
  { id: 'kotak', name: 'Kotak', smsHeaders: ['KOTAKB', 'KOTAK'] },
  { id: 'axis', name: 'Axis Bank', smsHeaders: ['AXISBK', 'AXISB'] },
  { id: 'indian', name: 'Indian Bank', smsHeaders: ['INDBNK'] },
  { id: 'icici', name: 'ICICI Bank', smsHeaders: ['ICICIB', 'ICICIT'] },
  { id: 'boi', name: 'Bank of India', smsHeaders: ['BOIIND'] },
  { id: 'idfc', name: 'IDFC FIRST', smsHeaders: ['IDFCFB'] },
  { id: 'indusind', name: 'IndusInd', smsHeaders: ['INDUSB'] },
  { id: 'yes', name: 'YES Bank', smsHeaders: ['YESBNK'] },
  { id: 'federal', name: 'Federal Bank', smsHeaders: ['FEDBNK'] },
];

/** The bank whose SMS header is `sender` (`AX-HDFCBK`, `JD-ICICIT-S`), or null. */
export function bankForSmsSender(sender: string): BankIdentity | null {
  const header = sender.trim().toUpperCase().split('-')[1];
  if (!header) return null;
  return BANKS.find((bank) => bank.smsHeaders.includes(header)) ?? null;
}

/** The bank's display name, or its id in capitals for a bank bapp does not list. */
export function bankName(bankId: string): string {
  return BANKS.find((bank) => bank.id === bankId)?.name ?? bankId.toUpperCase();
}

/** "HDFC Bank XX1234", as the pick list and Settings show an account. */
export function accountLabel(account: { bankId: string; last4: string }): string {
  return `${bankName(account.bankId)} XX${account.last4}`;
}
