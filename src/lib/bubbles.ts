// The spending bubbles on onboarding's "Where it goes": a bubble's area is its money.

/** Room for "Entertainment" on one line and an amount. Bubbles under it are drawn at it, so their area says "small", not how small. */
export const MIN_BUBBLE = 100;
/** The biggest bubble's share of the row: a few bubbles fill it, more sit three to a row so what a tap opens stays in view. */
const FEW = 3;
const MAX_SHARE_FEW = 0.5;
const MAX_SHARE = 0.34;
/** On a wide window the bubbles stop growing here. */
const MAX_BUBBLE = 200;

/** Diameters for `amounts` in a row `width` wide. The biggest amount gets the biggest bubble. */
export function bubbleSizes(amounts: readonly number[], width: number): number[] {
  const biggest = Math.max(...amounts, 0);
  const max = Math.max(MIN_BUBBLE, Math.min(MAX_BUBBLE, Math.floor(width * (amounts.length > FEW ? MAX_SHARE : MAX_SHARE_FEW))));
  return amounts.map((amount) => (biggest === 0 ? MIN_BUBBLE : Math.max(MIN_BUBBLE, Math.round(max * Math.sqrt(amount / biggest)))));
}
