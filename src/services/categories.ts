// SPEC.md section 6: merchant category code to tag, and the wallet suggestion order. Pure.
import type { CategoryTag, Wallet } from '@/types/ledger';
import type { MerchantMemory } from '@/types/payments';

const TAG_CODES: Record<CategoryTag, readonly string[]> = {
  food: ['5812', '5813', '5814'],
  groceries: ['5411', '5422', '5441', '5451', '5462', '5499'],
  entertainment: ['7832', '7841', '7922', '7929', '7991', '7996', '7999', '5815', '5816', '5817', '5818'],
  travel: ['4111', '4121', '4131', '5541', '5542', '4582'],
  shopping: ['5311', '5651', '5691', '5732', '5999'],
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

export type SuggestionReason = 'memory' | 'category' | 'other';
export type WalletSuggestion = { walletId: string; reason: SuggestionReason };

const bySortOrder = (a: Wallet, b: Wallet) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);

/**
 * SPEC.md section 6 suggestion order:
 * 1. merchant memory, skipped when that wallet is archived or gone;
 * 2. the category code's tag, to the active wallet with that tag (lowest sort order first);
 * 3. the "Other" system wallet.
 * Null only when none of these exists.
 */
export function suggestWallet(input: { wallets: Wallet[]; memory: MerchantMemory | null; mcc: string | null }): WalletSuggestion | null {
  const active = input.wallets.filter((w) => w.archivedAt === null).sort(bySortOrder);

  const remembered = input.memory && active.find((w) => w.id === input.memory!.walletId);
  if (remembered) return { walletId: remembered.id, reason: 'memory' };

  const tag = tagForMcc(input.mcc);
  const tagged = tag && active.find((w) => w.categoryTag === tag);
  if (tagged) return { walletId: tagged.id, reason: 'category' };

  const other = active.find((w) => w.isSystem);
  return other ? { walletId: other.id, reason: 'other' } : null;
}
