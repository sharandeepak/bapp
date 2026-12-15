// SPEC.md section 5, bank email: parsing and signal time. Pure: no storage, no clock. Tuned against
// masked samples in bank-email-parse.test.ts; add a row there before changing a pattern.
import { parseAmountInput } from '@/lib/money';
import type { BankEmail, BankEmailParse, BankProfile, EmailDebit, PrintedTime } from '@/types/mail';

/** A debit that has not happened or was undone. Parsing one would count a spend that never went through. */
const NOT_A_SPEND = /\bOTP\b|\bone[- ]time password\b|\breversed\b|\brefund(?:ed)?\b|\bfailed\b|\bdeclined\b|\b(?:will|to) be debited\b/i;
const STATEMENT = /\b(?:e-?)?statement\b/i;
const DEBIT_WORD = /\b(?:debited|sent|paid|spent|dr)\b/i;
const CREDIT_WORD = /\b(?:credited|received|deposited)\b/i;

const AMOUNT = /(?:\bRs\.?|\bINR|₹)\s*(\d[\d,]*(?:\.\d{1,2})?)/i;
const ACCOUNT = /\b(?:a\/c|acct|account)(?:\s*(?:no\.?|number))?(?:\s*ending(?:\s*with)?)?\s*[:.]?\s*(?:[x*]+)?(\d{4})(?!\d)/i;
/** HDFC: "to VPA sharmatea@ybl SHARMA TEA STALL on 14-12-26". */
const VPA = /\bVPA\s+(\S+@[a-z][a-z0-9]*)/i;
const VPA_NAME = /\bVPA\s+\S+\s+(.+?)\s+on\s+\d{1,2}[-/ ]/i;
/** A period then a letter continues an email domain (`support@hdfcbank.net`); a period then a space ends the sentence. */
const UPI_ID = /([a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9]{1,63})(?![a-z0-9@]|\.[a-z0-9])/i;
/** A VPA the bank masked, such as `ra******@okicici` or `XXXXXXXX45@ybl`. It cannot match a scanned UPI ID. */
const MASKED = /\*|x{3,}/i;
/** The reference must follow a keyword, so a 12-digit phone number is never taken for it. */
const REF_PATTERNS = [
  /\breference (?:number|no\.?)\s*(?:is\s*)?[:.]?\s*(\d{12})(?!\d)/i,
  /\b(?:UPI\s*)?Ref(?:erence)?(?:\s*No\.?|no)?\s*[:.]?\s*(\d{12})(?!\d)/i,
  /\bUPI[:/](?:P2[AM]\/)?(\d{12})(?!\d)/i,
  /\bRRN\s*[:.]?\s*(\d{12})(?!\d)/i,
];
/** Axis and others: "UPI/P2M/634800000004/SWIGGY". */
const NARRATION_NAME = /\bUPI\/P2[AM]\/\d{12}\/([^/.]+)/i;
const HAS_LETTER = /[a-z]/i;
/** "14-12-26", "14/12/2026" or "14-Dec-2026", then an optional "10:42:11" or "at 09:05 PM". */
const DATE_TIME = /\b(\d{1,2})[-/ ](\d{1,2}|[a-z]{3})[-/ ](\d{4}|\d{2})\b(?:,?\s*(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AP]M))?)?/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Banks print India time. India has no daylight saving. */
const INDIA_OFFSET = '+05:30';

/** The supported bank that sends from `from` (an address, or `Name <address>`), or null. */
export function bankForSender(from: string, banks: readonly BankProfile[]): BankProfile | null {
  const address = (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();
  if (address === '') return null;
  return banks.find((bank) => bank.senders.some((sender) => sender.toLowerCase() === address)) ?? null;
}

/** SPEC.md section 5, bank email parsing: the bank's own parse function, else the shared extractor. */
export function parseBankEmail(bank: BankProfile, email: BankEmail): BankEmailParse {
  return bank.parse ? bank.parse(email) : extractAlert(email);
}

/**
 * The shared extractor for the common alert shape. Not a debit: an OTP, reversal, refund, failed
 * payment, statement, credit, or anything with no debit word. A debit word with no amount is
 * unreadable: the alert's format changed.
 */
export function extractAlert(email: BankEmail): BankEmailParse {
  const text = `${email.subject}\n${email.body}`.replace(/\s+/g, ' ');
  if (NOT_A_SPEND.test(text) || STATEMENT.test(email.subject)) return { kind: 'not-debit' };
  const debitAt = text.search(DEBIT_WORD);
  const creditAt = text.search(CREDIT_WORD);
  if (debitAt < 0 || (creditAt >= 0 && creditAt < debitAt)) return { kind: 'not-debit' };

  const amountText = AMOUNT.exec(text)?.[1];
  const amount = amountText === undefined ? null : parseAmountInput(amountText);
  if (amount === null || amount <= 0) return { kind: 'unreadable' };
  const debit: EmailDebit = {
    amount,
    accountLast4: ACCOUNT.exec(text)?.[1] ?? null,
    payeeUpiId: payeeUpiId(text),
    payeeName: payeeName(text),
    upiRef: firstMatch(text, REF_PATTERNS),
    printed: printedTime(text),
  };
  return { kind: 'debit', debit };
}

/**
 * Spec, signal time: the printed transaction time (India time), else the sent-date header, else
 * when the provider received the email. Never the time bapp fetched it.
 */
export function emailSignalTime(printed: PrintedTime | null, sentAt: string | null, receivedAt: string): string {
  if (printed?.time) return new Date(`${printed.date}T${printed.time}${INDIA_OFFSET}`).toISOString();
  return sentAt ?? receivedAt;
}

function firstMatch(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const value = pattern.exec(text)?.[1]?.trim();
    if (value) return value;
  }
  return null;
}

function payeeUpiId(text: string): string | null {
  const vpa = VPA.exec(text)?.[1] ?? UPI_ID.exec(text)?.[1] ?? null;
  return vpa === null || MASKED.test(vpa.split('@')[0]) ? null : vpa;
}

function payeeName(text: string): string | null {
  for (const pattern of [VPA_NAME, NARRATION_NAME]) {
    const name = pattern.exec(text)?.[1]?.trim();
    if (name && !name.includes('@') && HAS_LETTER.test(name)) return name;
  }
  return null;
}

const pad = (n: number) => String(n).padStart(2, '0');

function printedTime(text: string): PrintedTime | null {
  const m = DATE_TIME.exec(text);
  if (!m) return null;
  const [, dayText, monthText, yearText, hourText, minuteText, secondText, meridiem] = m;
  const day = Number(dayText);
  const month = /^\d+$/.test(monthText) ? Number(monthText) : MONTHS.indexOf(monthText.toLowerCase()) + 1;
  const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
  // A day the month does not have (31-02) is not a date: JS engines roll it into the next month or
  // refuse it, and either way the signal time would be wrong.
  if (month < 1 || month > 12 || day < 1 || new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day) return null;
  const date = `${year}-${pad(month)}-${pad(day)}`;
  if (hourText === undefined) return { date, time: null };
  let hour = Number(hourText);
  if (meridiem) hour = (hour % 12) + (meridiem.toUpperCase() === 'PM' ? 12 : 0);
  // An impossible time would make the signal time an invalid date, and every fetch would fail on it.
  if (hour > 23 || Number(minuteText) > 59 || Number(secondText ?? 0) > 59) return { date, time: null };
  return { date, time: `${pad(hour)}:${minuteText}:${secondText ?? '00'}` };
}
