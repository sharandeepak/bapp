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

/** SPEC.md section 5, brands. Earlier groups win, so Swiggy Instamart is groceries, not food. */
const BRANDS: readonly [CategoryTag, readonly string[]][] = [
  ['groceries', ['instamart', 'blinkit', 'zepto', 'bigbasket', 'dmart', 'jiomart', 'grofers']],
  ['food', ['swiggy', 'zomato', 'eatsure', 'dominos', 'mcdonalds', 'starbucks', 'kfc']],
  ['travel', ['uber', 'olacabs', 'rapido', 'irctc', 'redbus', 'makemytrip', 'goibibo', 'indigo', 'iocl', 'indianoil', 'bpcl', 'hpcl', 'fastag']],
  ['shopping', ['amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'tatacliq']],
  ['entertainment', ['bookmyshow', 'netflix', 'spotify', 'hotstar', 'jiohotstar', 'pvr', 'inox', 'district']],
];

/** Every brand word in match order. The wallet card (Kotlin) gets the same list, resolved to wallets. */
export const BRAND_WORDS: readonly { word: string; tag: CategoryTag }[] = BRANDS.flatMap(([tag, words]) => words.map((word) => ({ word, tag })));

/**
 * Words of 5 or more letters also match the start of a longer word (`swiggyupi`). Shorter ones
 * must match whole. The card reads it from its published state (`CARD_RULES` in outside-card.ts).
 */
export const BRAND_PREFIX_MIN = 5;

/** Same rule as `wordMatches` in OutsideCard.kt (card-rules.json checks both). */
function wordMatches(brand: string, word: string): boolean {
  return word === brand || (brand.length >= BRAND_PREFIX_MIN && word.startsWith(brand));
}

/** Lower-case words of the payee name and of the UPI ID before `@`. */
function payeeWords(name: string | null, upiId: string | null): string[] {
  const handle = upiId?.split('@')[0] ?? '';
  return `${name ?? ''} ${handle}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** SPEC.md section 5: the brand's tag for a payee, or null. First brand in table order wins. */
export function tagForPayee(name: string | null, upiId: string | null): CategoryTag | null {
  const words = payeeWords(name, upiId);
  if (words.length === 0) return null;
  return BRAND_WORDS.find((b) => words.some((w) => wordMatches(b.word, w)))?.tag ?? null;
}

/**
 * SPEC.md section 5, brands: the wallet of the first brand word in `brands` order that matches the
 * payee, or null when none does or the first match has no wallet. `brands` is `brandRules` output,
 * the list the card also reads (`OutsideCard.brandWallet` in Kotlin).
 */
export function brandWallet(brands: readonly { word: string; walletId: string | null }[], payeeName: string | null, payeeUpiId: string | null): string | null {
  const words = payeeWords(payeeName, payeeUpiId);
  if (words.length === 0) return null;
  return brands.find((b) => words.some((w) => wordMatches(b.word, w)))?.walletId ?? null;
}

export type KnownWallet = { walletId: string; reason: 'memory' | 'brand' };

const activeSorted = (wallets: Wallet[]) => wallets.filter((w) => w.archivedAt === null).sort(bySortOrder);

/**
 * SPEC.md section 5, payments made outside bapp: merchant memory, then brand. Null when neither
 * finds an active wallet. Unlike `suggestWallet` there is no fallback to "Other".
 */
export function knownWallet(input: { wallets: Wallet[]; memory: MerchantMemory | null; payeeName: string | null; payeeUpiId: string | null }): KnownWallet | null {
  const active = activeSorted(input.wallets);
  const remembered = input.memory && active.find((w) => w.id === input.memory!.walletId);
  if (remembered) return { walletId: remembered.id, reason: 'memory' };
  const branded = brandWallet(brandRules(input.wallets), input.payeeName, input.payeeUpiId);
  return branded ? { walletId: branded, reason: 'brand' } : null;
}

/**
 * Every brand word in match order, resolved to the active wallet for its tag. A word whose tag has no
 * active wallet keeps a null wallet, so it still wins over later words, as in `knownWallet`:
 * Swiggy Instamart with no groceries wallet is unknown, not Food.
 */
export function brandRules(wallets: Wallet[]): { word: string; walletId: string | null }[] {
  const active = activeSorted(wallets);
  return BRAND_WORDS.map(({ word, tag }) => ({ word, walletId: active.find((w) => w.categoryTag === tag)?.id ?? null }));
}
