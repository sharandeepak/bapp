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
