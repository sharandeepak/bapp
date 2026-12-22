// SPEC.md section 6: merchant category code to tag. Pure. `payee/` weighs it against the payee's name.
import type { CategoryTag } from '@/types/ledger';

const TAG_CODES: Record<CategoryTag, readonly string[]> = {
  food: ['5812', '5813', '5814'],
  groceries: ['5411', '5422', '5441', '5451', '5462', '5499'],
  entertainment: ['7832', '7841', '7922', '7929', '7991', '7996', '7999', '5815', '5816', '5817', '5818'],
  travel: ['4111', '4112', '4121', '4131', '4582', '4722', '4784', '5541', '5542', '7523'],
  shopping: ['5137', '5262', '5311', '5331', '5651', '5691', '5732', '5977', '5999'],
  bills: ['4814', '4899', '4900'],
  health: ['5912', '8011', '8021', '8062', '8071', '8099'],
};

const CODE_TAG = new Map<string, CategoryTag>(
  (Object.entries(TAG_CODES) as [CategoryTag, readonly string[]][]).flatMap(([tag, codes]) => codes.map((code) => [code, tag] as const)),
);

/** Airline codes 3000 to 3299 are travel. */
const AIRLINES = { from: 3000, to: 3299 };

/**
 * The tag for a merchant category code, or null. Missing, `0000` (personal) and `7407`
 * (small-merchant code that hides the real category) never suggest: none of them is in the table.
 */
export function tagForMcc(mcc: string | null): CategoryTag | null {
  const code = mcc?.trim() ?? '';
  if (!/^\d{4}$/.test(code)) return null;
  const tag = CODE_TAG.get(code);
  if (tag) return tag;
  const n = Number(code);
  return n >= AIRLINES.from && n <= AIRLINES.to ? 'travel' : null;
}
