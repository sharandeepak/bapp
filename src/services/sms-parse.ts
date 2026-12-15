// SPEC.md section 5, parsing. Pure: no storage, no clock. Tuned against masked samples in
// modules/sms-inbox/contract/card-rules.json, which DebitSms.kt also runs; add a row there before
// changing a pattern here or there.
import { parseAmountInput } from '@/lib/money';
import type { ParsedDebitSms, SignalOrigin } from '@/types/payments';

import { bankForSmsSender } from './banks';

/** DLT sender header: two-letter operator prefix, 3 to 9 letters or digits, optional one-letter suffix. */
const BANK_SENDER = /^[A-Z]{2}-[A-Z0-9]{3,9}(-[A-Z])?$/i;

const DEBIT_WORD = /\b(debited|sent|paid|dr)\b/i;
const CREDIT_WORD = /\b(credited|received|cr)\b/i;
/**
 * Reminders, OTPs, failed or declined payments and reversals talk about a debit that has not
 * happened or was undone. Parsing one would confirm a payment that never went through.
 */
const NOT_YET = /\b(?:will|to) be debited\b|\bOTP\b|\bfailed\b|\bdeclined\b|\breversed\b/i;
const UPI_WORD = /\bUPI\b|\bVPA\b/i;

const AMOUNT_PATTERNS = [
  /(?:\bRs\.?|\bINR|₹)\s*(\d[\d,]*(?:\.\d{1,2})?)/i,
  // SBI writes "debited by 200.0" with no currency mark.
  /\bdebited by\s+(\d[\d,]*(?:\.\d{1,2})?)/i,
];

const UPI_ID = /([a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9]{1,63})(?![a-z0-9.@])/i;

/** The reference must follow a keyword, so a 12-digit phone number is never taken for it. */
const REF_PATTERNS = [
  /\b(?:UPI\s*)?Ref(?:erence)?(?:\s*No\.?|no)?\s*[:.]?\s*(\d{12})(?!\d)/i,
  /\bUPI[:/](?:P2[AM]\/)?(\d{12})(?!\d)/i,
  /\bRRN\s*[:.]?\s*(\d{12})(?!\d)/i,
];

const NAME_PATTERNS = [
  /(?:^|\n)To ([^\n]+)/, // HDFC: "To SHARMA TEA STALL" on its own line
  /;\s*([^;.\n]+?)\s+credited\b/i, // ICICI: "...; SHARMA TEA credited."
  /\btrf to\s+(.+?)\s+Ref/i, // SBI: "trf to SHARMA TEA Refno"
  /\bUPI\/P2[AM]\/\d{12}\/([^\n/]+)/i, // Axis and others: "UPI/P2M/<ref>/SHARMA TEA STALL"
];

const HAS_LETTER = /[a-z]/i;

/** SPEC.md section 5: true for a bank sender ID such as `AX-HDFCBK` or `JD-ICICIT-S`, false for a phone number. */
export function isBankSender(sender: string): boolean {
  return BANK_SENDER.test(sender.trim());
}

function firstMatch(body: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const value = pattern.exec(body)?.[1]?.trim();
    if (value) return value;
  }
  return null;
}

function isDebit(body: string): boolean {
  if (NOT_YET.test(body) || !UPI_WORD.test(body)) return false;
  const debitAt = body.search(DEBIT_WORD);
  if (debitAt < 0) return false;
  const creditAt = body.search(CREDIT_WORD);
  // ICICI debits say "...; SHARMA TEA credited." after "debited". A credit SMS says "credited" first.
  return creditAt < 0 || debitAt < creditAt;
}

function payeeName(body: string): string | null {
  for (const pattern of NAME_PATTERNS) {
    const name = pattern.exec(body)?.[1]?.trim();
    if (name && !name.includes('@') && HAS_LETTER.test(name)) return name;
  }
  return null;
}

/**
 * SPEC.md section 5: a UPI debit from a bank sender, or null. Skips personal numbers, credits,
 * non-UPI debits, OTPs and reminders. `receivedAt` is unused today; banks put dates in many formats
 * and the inbox time is the one the matcher trusts.
 */
export function parseBankSms(sender: string, body: string, _receivedAt: string): ParsedDebitSms | null {
  if (!isBankSender(sender) || !isDebit(body)) return null;
  const amountText = firstMatch(body, AMOUNT_PATTERNS);
  const amount = amountText === null ? null : parseAmountInput(amountText);
  if (amount === null || amount <= 0) return null;
  return {
    amount,
    payeeUpiId: UPI_ID.exec(body)?.[1] ?? null,
    payeeName: payeeName(body),
    upiRef: firstMatch(body, REF_PATTERNS),
  };
}

/**
 * The account a debit SMS names: "A/C *1234", "a/c **1234", "AC X1234", "A/c no. XX1234", "account
 * ending 1234". Fewer than four digits (ICICI's "Acct XX123") names no account.
 */
const ACCOUNT = /\b(?:a\/c|ac|acct|account)(?:\s*(?:no\.?|number))?(?:\s*ending(?:\s*with)?)?\s*[:.]?\s*[x*]*(\d{3,})(?!\d)/i;

/**
 * SPEC.md section 5, tracked accounts: the bank (from the sender header) and the account's last
 * four digits of a bank SMS. Either is null when the SMS does not say.
 */
export function parseSmsAccount(sender: string, body: string): Pick<SignalOrigin, 'bankId' | 'accountLast4'> {
  const digits = ACCOUNT.exec(body)?.[1] ?? null;
  return { bankId: bankForSmsSender(sender)?.id ?? null, accountLast4: digits !== null && digits.length >= 4 ? digits.slice(-4) : null };
}
