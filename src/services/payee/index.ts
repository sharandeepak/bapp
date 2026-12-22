// SPEC.md section 5, "Which kind of shop": the one place that turns a payee into a category and a
// wallet. Pay, the wallet card, the scan, onboarding and Category check all read it. Pure.
import { CATEGORY_TAGS, type CategoryTag, type Wallet } from '@/types/ledger';
import type { CardShops } from '@/types/payments';

import { tagForMcc } from '../categories';
import { BRAND_PREFIX_MIN, matchShop, type MatchRules } from './match';
import { COMPANY_WORDS, NOT_SHOPS, SHOPS, type ShopTerms } from './shops';

export { BRAND_PREFIX_MIN } from './match';
export { COMPANY_WORDS } from './shops';

/** What bapp knows about who was paid. */
export type PayeeClue = {
  /** The QR's `pn`, or the payee name in a bank message. */
  name: string | null;
  upiId: string | null;
  /** The QR's `mc`. Always null for a bank message, which carries none. */
  code: string | null;
};

/**
 * `sure`: a shop bapp knows by name. A bank message is added to its wallet on its own.
 * `likely`: a guess from the QR's code or a shop-type word. It is only ever preselected.
 */
export type Confidence = 'sure' | 'likely' | 'none';

export type ShopKind = {
  tag: CategoryTag | null;
  confidence: Confidence;
  reason: 'brand' | 'code' | 'word' | 'unknown';
};

export type Suggestion = ShopKind & {
  /** The first active wallet with the tag, in sort order. Never "Other", which has no limit. */
  walletId: string | null;
};

const UNKNOWN: ShopKind = { tag: null, confidence: 'none', reason: 'unknown' };

/** One group per category, then the payees that are not shops. */
const GROUPS: readonly { tag: CategoryTag | null; terms: ShopTerms }[] = [...CATEGORY_TAGS.map((tag) => ({ tag, terms: SHOPS[tag] })), { tag: null, terms: NOT_SHOPS }];
const TERMS = GROUPS.map((g) => g.terms);

export const MATCH_RULES: MatchRules = { brandPrefixMin: BRAND_PREFIX_MIN, companyWords: COMPANY_WORDS };

/**
 * What kind of shop the payee is. The first evidence wins: a shop's name, the QR's category code,
 * a shop-type word. A shop's name comes before the code because it can be more exact: Swiggy
 * Instamart is groceries even when its code says food.
 */
export function shopKind(clue: PayeeClue): ShopKind {
  const match = matchShop(TERMS, clue, MATCH_RULES);
  const tag = match && GROUPS[match.group].tag;
  if (tag && match?.level === 'sure') return { tag, confidence: 'sure', reason: 'brand' };
  const coded = tagForMcc(clue.code);
  if (coded) return { tag: coded, confidence: 'likely', reason: 'code' };
  return tag ? { tag, confidence: 'likely', reason: 'word' } : UNKNOWN;
}

const bySortOrder = (a: Wallet, b: Wallet) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);

function walletFor(wallets: readonly Wallet[], tag: CategoryTag | null): string | null {
  if (tag === null) return null;
  return wallets.filter((w) => w.archivedAt === null && !w.isSystem && w.categoryTag === tag).sort(bySortOrder)[0]?.id ?? null;
}

/**
 * The payee's kind and the wallet for it. `walletId` is null when the kind is unknown or has no
 * wallet: Swiggy Instamart with no groceries wallet is not placed in Food.
 */
export function suggest(clue: PayeeClue, wallets: readonly Wallet[]): Suggestion {
  const kind = shopKind(clue);
  return { ...kind, walletId: walletFor(wallets, kind.tag) };
}

/** The shop list the wallet card reads: each group with its wallet, or null when it has none. */
export function cardShops(wallets: readonly Wallet[]): CardShops[] {
  return GROUPS.map(({ tag, terms }) => ({ walletId: walletFor(wallets, tag), brands: [...terms.brands], names: [...terms.names], words: [...terms.words] }));
}
