// SPEC.md section 5, "Which kind of shop": finds a payee in groups of shop terms. Pure. The wallet
// card runs the same steps in Kotlin (`ShopMatch.kt`), and card-rules.json checks both.
import type { ShopTerms } from './shops';

/**
 * Brand names of 5 or more letters also match the start of one longer word (`swiggyupi`) and a name
 * split into other words (`BIG BASKET`). Shorter ones must match word for word. The card reads this
 * from its published state (`CARD_RULES` in outside-card.ts).
 */
export const BRAND_PREFIX_MIN = 5;

export type ShopMatch = {
  /** Which of the groups matched. */
  group: number;
  /** `sure`: a shop's name. `likely`: only a shop-type word. */
  level: 'sure' | 'likely';
};

export type MatchRules = { brandPrefixMin: number; companyWords: readonly string[] };

/** Lower-case words. An apostrophe joins, so "Domino's" is `dominos`. */
const wordsOf = (text: string): string[] => text.toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);

/**
 * `words`, joined, are exactly `term`. They may be split in other places than the list writes them,
 * except at a letter on its own, which is a person's initial: "BIG BASKET" is BigBasket, and "P Uma"
 * is not Puma. The list writes a shop printed that way with its spaces ("d mart").
 */
function spells(words: readonly string[], term: string): boolean {
  return words.join('') === term.replaceAll(' ', '') && (words.length === term.split(' ').length || words.every((word) => word.length > 1));
}

/**
 * `brand` starts at some word of `words`. Of `prefixMin` or more letters, it may run on inside that
 * one word, or be split into other words. Then it must end where a word ends: "Max Hospitality" is
 * not Max Hospital.
 */
function hasBrand(words: readonly string[], brand: string, prefixMin: number): boolean {
  const letters = brand.replaceAll(' ', '');
  const count = brand.split(' ').length;
  if (letters.length < prefixMin) return words.some((_, start) => start + count <= words.length && words.slice(start, start + count).join('') === letters);
  return words.some((word, start) => {
    if (word.startsWith(letters)) return true;
    let end = start;
    for (let length = 0; end < words.length && length < letters.length; end++) length += words[end].length;
    return spells(words.slice(start, end), brand);
  });
}

/** The words of the payee name with the company words at its end dropped. */
function bareName(words: readonly string[], companyWords: readonly string[]): readonly string[] {
  let end = words.length;
  while (end > 1 && companyWords.includes(words[end - 1])) end -= 1;
  return words.slice(0, end);
}

/**
 * The group `payee` belongs to, or null. The longest shop name wins, so "Swiggy Instamart" beats
 * "Swiggy"; of two as long, the earlier group. With no shop name, a shop-type word decides when
 * every such word is in one group: "Medical and Tea" is null.
 */
export function matchShop(groups: readonly ShopTerms[], payee: { name: string | null; upiId: string | null }, rules: MatchRules): ShopMatch | null {
  const name = wordsOf(payee.name ?? '');
  const handle = wordsOf(payee.upiId?.split('@')[0] ?? '');
  const bare = bareName(name, rules.companyWords);

  let best: { group: number; length: number } | null = null;
  groups.forEach((terms, group) => {
    const offer = (term: string) => {
      const length = term.replaceAll(' ', '').length;
      if (best === null || length > best.length) best = { group, length };
    };
    for (const brand of terms.brands) if (hasBrand(name, brand, rules.brandPrefixMin) || hasBrand(handle, brand, rules.brandPrefixMin)) offer(brand);
    for (const whole of terms.names) if (spells(bare, whole)) offer(whole);
  });
  if (best !== null) return { group: (best as { group: number }).group, level: 'sure' };

  const said = new Set([...name, ...handle]);
  const guesses = groups.flatMap((terms, group) => (terms.words.some((word) => said.has(word)) ? [group] : []));
  return guesses.length === 1 ? { group: guesses[0], level: 'likely' } : null;
}
