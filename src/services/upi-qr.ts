// SPEC.md section 6: parse a scanned `upi://pay?...` string. Pure, no device calls.
import { UPI_LIMIT } from '@/lib/money';
import type { Paise } from '@/types/ledger';
import type { ParsedQr, QrParseError } from '@/types/payments';

export type QrParseResult = { ok: true; qr: ParsedQr } | { ok: false; error: QrParseError };

/** Scheme and host are case-insensitive. Anything after `?` is the query. */
const UPI_PAY = /^upi:\/\/pay(?:\?([\s\S]*))?$/i;

/** Rupees with at most two decimal places. No sign, no exponent, no grouping. */
const AMOUNT = /^(\d+)(?:\.(\d{1,2}))?$/;

/** Form-style decode: `+` is a space. A malformed escape keeps the text as written. */
function decode(value: string): string {
  const spaced = value.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

/** Query parameters with lower-cased names. The first occurrence of a name wins. */
function readQuery(query: string): Map<string, string> {
  const params = new Map<string, string>();
  for (const part of query.split('&')) {
    if (part === '') continue;
    const eq = part.indexOf('=');
    const name = decode(eq === -1 ? part : part.slice(0, eq)).toLowerCase();
    const value = eq === -1 ? '' : decode(part.slice(eq + 1));
    if (!params.has(name)) params.set(name, value);
  }
  return params;
}

function optional(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

/** `undefined` for an invalid amount. Zero means the shop left the amount open. */
function parseAmount(value: string | undefined): Paise | null | undefined {
  const text = value?.trim() ?? '';
  if (text === '') return null;
  const match = AMOUNT.exec(text);
  if (!match) return undefined;
  const paise = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(paise)) return undefined;
  return paise === 0 ? null : paise;
}

/**
 * Parses a UPI payment QR. `raw` is the input string unchanged, so the share path can render the
 * exact QR again (rebuilding it can break a signed QR). Errors, in order: `not_upi`,
 * `missing_payee`, `invalid_amount`, `over_limit` (above ₹1,00,000).
 */
export function parseUpiQr(text: string): QrParseResult {
  const match = UPI_PAY.exec(text);
  if (!match) return { ok: false, error: 'not_upi' };

  const params = readQuery(match[1] ?? '');
  const payeeUpiId = optional(params.get('pa'));
  if (payeeUpiId === null) return { ok: false, error: 'missing_payee' };

  const amount = parseAmount(params.get('am'));
  if (amount === undefined) return { ok: false, error: 'invalid_amount' };
  if (amount !== null && amount > UPI_LIMIT) return { ok: false, error: 'over_limit' };

  return {
    ok: true,
    qr: {
      raw: text,
      payeeUpiId,
      payeeName: optional(params.get('pn')),
      mcc: optional(params.get('mc')),
      amount,
      note: optional(params.get('tn')),
      ref: optional(params.get('tr')),
    },
  };
}

/** Paise as UPI's `am`: rupees with two decimals, "200.00". */
function amountParam(amount: Paise): string {
  return `${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, '0')}`;
}

/** A whole surrogate pair, or a lone half of one. A lone half makes `encodeURIComponent` throw. */
const SURROGATES = /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g;

/** Drops half an emoji (cut by a length limit) and keeps whole ones. */
function wellFormed(text: string): string {
  return text.replace(SURROGATES, (unit) => (unit.length === 2 ? unit : ''));
}

/** `value` is null for a pair written without `=`, which goes out unchanged. */
type Pair = { name: string; key: string; value: string | null };

/**
 * SPEC.md section 4, "Prefilled": the query string handed to the UPI app so it opens with the
 * payee and amount filled in. Every pair from the scanned QR is kept as written. Each `am` that
 * already equals `amount` stays untouched, so a signed, shop-set QR goes out byte for byte; any
 * other `am` (empty, zero, a second one) is set in place, and one is added when there is none.
 * `cu=INR` is added when missing or set in place when empty. `note` becomes `tn` only when the
 * shop set none (absent or blank). Null when `raw` is not a `upi://pay` link. Throws when
 * `amount` is not positive whole paise.
 */
export function prefillQuery(raw: string, amount: Paise, note: string): string | null {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new RangeError('Payment amount must be positive whole paise');
  const match = UPI_PAY.exec(raw);
  if (!match) return null;

  const pairs: Pair[] = (match[1] ?? '')
    .split('&')
    .filter((part) => part !== '')
    .map((part) => {
      const eq = part.indexOf('=');
      const key = eq === -1 ? part : part.slice(0, eq);
      return { key, name: decode(key).toLowerCase(), value: eq === -1 ? null : part.slice(eq + 1) };
    });
  const blank = (pair: Pair) => decode(pair.value ?? '').trim() === '';
  /** Sets every `name` pair that `keep` rejects, in place. Adds one when there is none. */
  const ensure = (name: string, value: string, keep: (pair: Pair) => boolean) => {
    const found = pairs.filter((pair) => pair.name === name);
    if (found.length === 0) pairs.push({ name, key: name, value });
    for (const pair of found) if (!keep(pair)) pair.value = value;
  };

  ensure('am', amountParam(amount), (pair) => parseAmount(decode(pair.value ?? '')) === amount);
  ensure('cu', 'INR', (pair) => !blank(pair));
  const text = wellFormed(note).trim();
  if (text !== '' && pairs.every((pair) => pair.name !== 'tn' || blank(pair))) ensure('tn', encodeURIComponent(text), () => false);
  return pairs.map((pair) => (pair.value === null ? pair.key : `${pair.key}=${pair.value}`)).join('&');
}

/** A non-empty `sign` pair: the shop's PSP signed the QR, so any change to it breaks the payment. */
function isSigned(query: string): boolean {
  return query.split('&').some((part) => {
    const eq = part.indexOf('=');
    if (eq === -1 || decode(part.slice(0, eq)).toLowerCase() !== 'sign') return false;
    return decode(part.slice(eq + 1)).trim() !== '';
  });
}

/**
 * SPEC.md section 4, "Prefilled" for apps that take a QR image (GPay): the QR text drawn into the
 * image, with the amount and note as in `prefillQuery`. A signed QR goes out unchanged, because
 * adding an amount breaks its signature; `amountFilled` then says whether the shop set it. Null
 * when `raw` is not a `upi://pay` link. Throws when `amount` is not positive whole paise.
 */
export function prefillQrText(raw: string, amount: Paise, note: string): { text: string; amountFilled: boolean } | null {
  const query = prefillQuery(raw, amount, note);
  if (query === null) return null;
  if (isSigned(UPI_PAY.exec(raw)?.[1] ?? '')) {
    const parsed = parseUpiQr(raw);
    return { text: raw, amountFilled: parsed.ok && parsed.qr.amount === amount };
  }
  return { text: `upi://pay?${query}`, amountFilled: true };
}
