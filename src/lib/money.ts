// Pure money helpers. Importable from every layer: no React, Expo, storage or service imports.
// SPEC.md section 2: amounts are integer paise, display uses Indian grouping (₹1,00,000).
import type { Paise } from '@/types/ledger';

/** UPI limit for one payment (SPEC.md section 6). */
export const UPI_LIMIT: Paise = 1_00_000 * 100;

/** Indian digit grouping: 1234567 -> "12,34,567". */
function groupIndian(rupees: number): string {
  const digits = String(rupees);
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/**
 * Formats paise for display. Whole rupees drop the decimals: 20000 -> "₹200", 20050 -> "₹200.50".
 * Negative values keep a leading minus: -6000 -> "-₹60". Throws on a fraction of a paisa.
 */
export function formatINR(paise: Paise): string {
  if (!Number.isSafeInteger(paise)) throw new Error(`Money must be whole paise, got ${paise}`);
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const rest = abs % 100;
  const decimals = rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`;
  return `${sign}₹${groupIndian(rupees)}${decimals}`;
}

/**
 * Parses typed rupees into paise. Accepts "200", "200.5", "200.50", "1,000", "₹ 1,000".
 * Returns null for empty, non-numeric, negative, more than two decimal places, spaces inside the
 * number, or a value too large to hold exactly.
 */
export function parseAmountInput(text: string): Paise | null {
  const cleaned = text.trim().replace(/^₹\s*/, '').replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ''] = cleaned.split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(paise) ? paise : null;
}
