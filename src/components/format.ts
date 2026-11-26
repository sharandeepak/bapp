// Display helpers shared by the components. Money arrives as integer paise.
import { formatINR } from '@/lib/money';
import type { Paise } from '@/types/ledger';
import type { ThemeColors } from '@/theme';

const MINUS = '−';

/** `formatINR` with the design's minus sign: -6000 shows as "−₹60" (U+2212). */
export function displayINR(paise: Paise): string {
  return formatINR(paise).replace('-', MINUS);
}

/** Money in shows a leading plus ("+₹1,000"); money out shows the plain amount ("₹200"). */
export function directedINR(paise: Paise, direction: 'in' | 'out'): string {
  return direction === 'in' ? `+${displayINR(Math.abs(paise))}` : displayINR(Math.abs(paise));
}

/**
 * The design's fixed white (#FFFFFF in light and dark): overlays on vivid tiles, UPI logo
 * circles and the toast check. `onDanger` is the only token with that value in both schemes.
 * TODO(theme): swap for a dedicated `white` token when one lands.
 */
export function fixedWhite(colors: ThemeColors): string {
  return colors.onDanger;
}

/**
 * Shows typed rupees as money while the person types: "1000" shows "₹1,000", "200.5" shows
 * "₹200.5", "" shows "₹0". Digits after the point are kept as typed so the caret follows them.
 */
export function typedAmountLabel(text: string): string {
  const [whole, fraction] = text.replace(/[^\d.]/g, '').split('.');
  const rupees = Number(whole || '0');
  const grouped = formatINR(Number.isSafeInteger(rupees * 100) ? rupees * 100 : 0);
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}
