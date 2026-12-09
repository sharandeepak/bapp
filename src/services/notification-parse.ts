// .scratch/payment-signals/spec.md, parsing notifications. Pure: no storage, no clock. The exact
// wording per app is not known yet; add a row to notification-parse.test.ts before changing a
// pattern. UpiNotification.kt keeps a Kotlin copy (notification-parse-kotlin.test.ts checks it).
import { parseAmountInput } from '@/lib/money';
import type { ParsedDebitSms } from '@/types/payments';
import { UPI_APP_IDS, type UpiAppId } from '@/types/settings';

/** An outgoing payment that went through. */
const SUCCESS_WORD = /\b(?:paid|sent|debited|successful(?:ly)?)\b/i;
/**
 * Money in, requests, failures, waiting states, promotions and bills. Any of these means the
 * notification is not a spend that happened, whatever success word it also has.
 */
const REJECT_WORD =
  /\b(?:received|requests?|requested|failed|declined|pending|processing|cashback|rewards?|offers?|reminder|due|refund(?:ed)?|credited|reversed|won)\b/i;
/** Decimals are taken whole, so "₹1.234" is refused rather than read as ₹1.23. */
const AMOUNT = /(?:₹|\bRs\.?|\bINR)\s*(\d[\d,]*(?:\.\d+)?)/i;
/** A trailing full stop ends the sentence, not the UPI ID. */
const UPI_ID = /([a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9]{1,63})(?![a-z0-9@]|\.[a-z0-9])/i;
/** The reference must follow a keyword, so a 12-digit phone number is never taken for it. */
const REF = /\b(?:UPI\s*)?(?:Ref(?:erence)?|RRN|UTR|Txn(?:\s*ID)?|Transaction\s*ID)(?:\s*No\.?|no)?\s*[:.]?\s*(\d{12})(?!\d)/i;
/** "paid to SHARMA TEA STALL using UPI": the payee runs to a stop word, a full stop or the line end. */
const NAME_TO = /\bto\s+(.+?)\s*(?:\b(?:using|via|from|on|with|through|for|successfully|successful)\b|[.!,](?:\s|$)|\n|$)/i;
/** Words that make a title a status line or the app's name, not a payee. */
const NOT_A_NAME = /\b(?:paid|sent|payments?|successful(?:ly)?|debited|transaction|upi|money|bank|google pay|gpay|phonepe|paytm|cred|bhim)\b/i;
const HAS_LETTER = /[a-z]/i;
const HAS_DIGIT = /\d/;

/** Every pattern, in the order UpiNotification.kt declares its copies. */
export const NOTIFICATION_PATTERNS: readonly RegExp[] = [SUCCESS_WORD, REJECT_WORD, AMOUNT, UPI_ID, REF, NAME_TO, NOT_A_NAME, HAS_LETTER, HAS_DIGIT];

function payeeName(text: string, title: string): string | null {
  const named = NAME_TO.exec(text)?.[1]?.trim();
  if (named) return !named.includes('@') && HAS_LETTER.test(named) ? named : null;
  // GPay may put the payee alone in the title, with the amount in the body.
  const t = title.trim();
  if (t && HAS_LETTER.test(t) && !HAS_DIGIT.test(t) && !t.includes('@') && !NOT_A_NAME.test(t)) return t;
  return null;
}

/**
 * A successful outgoing UPI payment, or null. Needs an amount and a success word; refuses any
 * reject word. `app` and `postedAt` are unused today: the patterns are shared by every app until
 * real samples show per-app wording, and the listener's post time is the one the scan trusts.
 */
export function parseUpiNotification(_app: UpiAppId, title: string, body: string, _postedAt: string): ParsedDebitSms | null {
  const text = [title, body].filter((part) => part.trim() !== '').join('\n');
  if (!SUCCESS_WORD.test(text) || REJECT_WORD.test(text)) return null;
  const amountText = AMOUNT.exec(text)?.[1];
  const amount = amountText === undefined ? null : parseAmountInput(amountText);
  if (amount === null || amount <= 0) return null;
  return {
    amount,
    payeeUpiId: UPI_ID.exec(text)?.[1] ?? null,
    payeeName: payeeName(text, title),
    upiRef: REF.exec(text)?.[1] ?? null,
  };
}

/** Story 28: every digit becomes "#", so a shared sample shows the wording but no amount, reference or number. */
export function maskDigits(text: string): string {
  return text.replace(/\d/g, '#');
}

/** Merchant memory key for a payee name: lower-case words, single spaces. Null with no letter. */
export function payeeNameKey(name: string | null): string | null {
  if (name === null) return null;
  const key = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return HAS_LETTER.test(key) ? key : null;
}

/**
 * A notification signal id: `n-<app>-<unique>`. The `n-` keeps it apart from Android SMS ids; the
 * app lets Entry detail name it without a lookup. NotificationSignalStore.kt makes the same shape.
 */
export function notificationSignalId(app: UpiAppId, unique: string): string {
  return `n-${app}-${unique}`;
}

/** The UPI app a signal id names, or null for an SMS id or anything else. */
export function appOfSignal(id: string | null): UpiAppId | null {
  const app = id?.match(/^n-([a-z]+)-/)?.[1];
  return app && (UPI_APP_IDS as readonly string[]).includes(app) ? (app as UpiAppId) : null;
}
