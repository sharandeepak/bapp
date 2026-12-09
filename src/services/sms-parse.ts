// SPEC.md section 5, parsing. Pure: no storage, no clock. Tuned against masked samples in
// sms-parse.test.ts; add a row there before changing a pattern.
import { parseAmountInput } from '@/lib/money';
import type { ParsedDebitSms } from '@/types/payments';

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

/**
 * Every pattern, in the order DebitSms.kt declares its copies. The outside-payment card parses SMS
 * in Kotlin before the app starts; sms-parse-kotlin.test.ts fails when the two lists drift.
 */
export const PARSE_PATTERNS: readonly RegExp[] = [
  BANK_SENDER, DEBIT_WORD, CREDIT_WORD, NOT_YET, UPI_WORD, ...AMOUNT_PATTERNS, UPI_ID, ...REF_PATTERNS, ...NAME_PATTERNS, HAS_LETTER,
];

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
