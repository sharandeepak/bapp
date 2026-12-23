// SPEC.md section 7, F1 "Set free": the rules behind the guess, the bubbles, the squeeze, the wallets
// and the goal. Pure. What a person moves or squeezes lives in the onboarding screens only.
import { formatINR } from '@/lib/money';
import { CATEGORY_TAGS, type CategoryTag, type Paise, type PeriodKey, type WalletInput } from '@/types/ledger';
import type { GoalKind } from '@/types/goal';

import { CATEGORY_LOOK, REST_KEY, spendingBubbles, type Shop, type SpendingPicture } from './spending';
import { CATEGORY_LABELS, DEFAULT_WALLET_DRAFTS, onboardingWalletInputs } from './wallet-setup';

export const GUESS = { min: 5_000_00, max: 1_00_000_00, step: 2_500_00, start: 15_000_00 } as const;
/** Fewer payments than this in 30 days say too little, so the guess is used. */
export const MIN_PAYMENTS = 10;
/** A category under this share of the money joins "Everything else". */
const MIN_CATEGORY_SHARE = 0.03;
export const SQUEEZE_STEP: Paise = 100_00;
const WALLET_STEP: Paise = 50_00;

export const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** One coin is ₹2,500. */
export const coinCount = (guess: Paise): number => Math.round(guess / GUESS.step);

/** How far off the guess was. */
export function guessLine(guess: Paise, total: Paise): string {
  if (total > guess) return `${formatINR(total - guess)} got past you.`;
  return total < guess ? `You guessed ${formatINR(guess - total)} too high.` : 'You guessed it exactly.';
}

/** Why the guess is used after all, or null with enough payments. `where`: "SMS" or "email". */
export function tooFewLine(payments: number, where: string): string | null {
  if (payments >= MIN_PAYMENTS) return null;
  return `${payments === 0 ? 'No payments' : `Only ${plural(payments, 'payment')}`} in your ${where}, so let's use your guess.`;
}

/** One bubble of a plan. Only one with a `tag` becomes a wallet, so only that one can be squeezed. */
export type PlanBubble = { key: string; label: string; tag: CategoryTag | null; amount: Paise; shops: Shop[] };

/** "Where does most of it go?": the six it asks about, in order. */
export const GUESS_TAGS = ['food', 'groceries', 'travel', 'shopping', 'entertainment', 'bills'] as const satisfies readonly CategoryTag[];
export type GuessTag = (typeof GUESS_TAGS)[number];
/** How often each was tapped, 0 to `MAX_TAPS`. */
export type Weights = Readonly<Record<GuessTag, number>>;
export const EVEN_WEIGHTS: Weights = { food: 0, groceries: 0, travel: 0, shopping: 0, entertainment: 0, bills: 0 };
const MAX_TAPS = 3;

/** A tap makes one heavier, up to three times. The next tap starts it over, so a wrong tap can be undone. */
export const heavier = (weights: Weights, tag: GuessTag): Weights => ({ ...weights, [tag]: weights[tag] === MAX_TAPS ? 0 : weights[tag] + 1 });

/** `total` shared by weight in whole ₹50s. The heaviest takes what is left over, so they add up to it. */
export function guessBubbles(total: Paise, weights: Weights): PlanBubble[] {
  const parts = GUESS_TAGS.reduce((sum, tag) => sum + 1 + weights[tag], 0);
  const amounts = GUESS_TAGS.map((tag) => Math.floor((total * (1 + weights[tag])) / parts / WALLET_STEP) * WALLET_STEP);
  const heaviest = amounts.indexOf(Math.max(...amounts));
  amounts[heaviest] += total - amounts.reduce((a, b) => a + b, 0);
  return GUESS_TAGS.map((tag, i) => ({ key: tag, label: CATEGORY_LABELS[tag], tag, amount: amounts[i], shops: [] }));
}

/** Where a shop was moved in this picture, by shop key. Never remembered. */
export type ShopMove = CategoryTag | 'not-spending';
export type ShopMoves = Readonly<Record<string, ShopMove>>;

export function movedPicture(picture: SpendingPicture, moves: ShopMoves): SpendingPicture {
  const shops = picture.shops.flatMap((shop): Shop[] => {
    const move = moves[shop.key];
    if (move === undefined) return [shop];
    return move === 'not-spending' ? [] : [{ ...shop, tag: move, confidence: 'sure' }];
  });
  return { shops, amount: shops.reduce((sum, s) => sum + s.amount, 0), payments: shops.reduce((sum, s) => sum + s.payments, 0) };
}

const planBubble = (key: string, label: string, tag: CategoryTag | null, shops: Shop[]): PlanBubble => ({ key, label, tag, amount: shops.reduce((sum, s) => sum + s.amount, 0), shops });

/** Categories of at least 3%, the most money first, and "Everything else" last. */
function categoryBubbles(picture: SpendingPicture): PlanBubble[] {
  const known = CATEGORY_TAGS.map((tag) => planBubble(tag, CATEGORY_LABELS[tag], tag, picture.shops.filter((s) => s.tag === tag)))
    .filter((b) => b.shops.length > 0 && b.amount >= picture.amount * MIN_CATEGORY_SHARE)
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
  const shown = new Set(known.map((b) => b.tag));
  const rest = picture.shops.filter((s) => s.tag === null || !shown.has(s.tag));
  return rest.length > 0 ? [...known, planBubble(REST_KEY, 'Everything else', null, rest)] : known;
}

/** Step 3: categories when bapp recognises enough, else the biggest shops, to say what they are. */
export function pictureBubbles(picture: SpendingPicture): { by: 'category' | 'shop'; bubbles: PlanBubble[] } {
  const { by, bubbles } = spendingBubbles(picture);
  return { by, bubbles: by === 'category' ? categoryBubbles(picture) : bubbles.map(({ key, label, tag, amount, shops }) => ({ key, label, tag, amount, shops })) };
}

/** Steps 4 to 8: always categories, because only they become wallets. Null when no bubble has one. */
export function bubblesOf(picture: SpendingPicture): PlanBubble[] | null {
  const bubbles = categoryBubbles(picture);
  return bubbles.some((b) => b.tag !== null) ? bubbles : null;
}

/** The biggest bubble that can become a wallet. */
export const biggest = (bubbles: readonly PlanBubble[]): PlanBubble | null => bubbles.filter((b) => b.tag !== null).reduce<PlanBubble | null>((top, b) => (top === null || b.amount > top.amount ? b : top), null);

/** What was squeezed out of each bubble, by its key. */
export type Cuts = Readonly<Record<string, Paise>>;

export const cutOf = (cuts: Cuts, bubble: Pick<PlanBubble, 'key'>): Paise => cuts[bubble.key] ?? 0;

/** ₹100 more may come out: the bubble has a category, and keeps at least 30% of itself. Whole paise, so exactly 70% is allowed. */
export const canSqueeze = (cuts: Cuts, bubble: PlanBubble): boolean => bubble.tag !== null && (cutOf(cuts, bubble) + SQUEEZE_STEP) * 10 <= bubble.amount * 7;

export const squeeze = (cuts: Cuts, bubble: PlanBubble): Cuts => (canSqueeze(cuts, bubble) ? { ...cuts, [bubble.key]: cutOf(cuts, bubble) + SQUEEZE_STEP } : cuts);

/** Set free each month. */
export const setFree = (cuts: Cuts): Paise => Object.values(cuts).reduce((sum, cut) => sum + cut, 0);

/** The two wallets Skip gives. */
export function defaultWallets(): WalletInput[] {
  const check = onboardingWalletInputs(DEFAULT_WALLET_DRAFTS);
  if (!check.ok) throw new Error(check.message);
  return check.inputs;
}

/** One wallet per category: spent minus squeezed, down to a whole ₹50 and never under it. With none, the two defaults. */
export function planWallets(bubbles: readonly PlanBubble[], cuts: Cuts): WalletInput[] {
  const wallets = bubbles.flatMap((b): WalletInput[] =>
    b.tag === null
      ? []
      : [{ name: b.label, ...CATEGORY_LOOK[b.tag], categoryTag: b.tag, monthlyAmount: Math.max(WALLET_STEP, Math.floor((b.amount - cutOf(cuts, b)) / WALLET_STEP) * WALLET_STEP), unusedMoney: 'expire' }],
  );
  return wallets.length > 0 ? wallets : defaultWallets();
}

/** `inText`: how a sentence names it, "₹1,200 a month now belongs to your scooter." Prices are starting points, not quotes. */
export const GOALS: Record<GoalKind, { name: string; inText: string; one: string; many: string; price: Paise }> = {
  goa: { name: 'Goa', inText: 'Goa', one: 'trip to Goa', many: 'trips to Goa', price: 20_000_00 },
  ladakh: { name: 'Ladakh', inText: 'Ladakh', one: 'Ladakh trek', many: 'Ladakh treks', price: 30_000_00 },
  scooter: { name: 'Scooter', inText: 'your scooter', one: 'scooter', many: 'scooters', price: 80_000_00 },
  cushion: { name: 'Safety cushion', inText: 'your safety cushion', one: 'safety cushion', many: 'safety cushions', price: 40_000_00 },
};

const PRICE = { min: 2_000_00, max: 3_00_000_00, step: 1_000_00, bigStep: 5_000_00, bigFrom: 40_000_00 } as const;

/** One step up or down: ₹1,000, and ₹5,000 above ₹40,000. */
export function stepPrice(price: Paise, direction: 1 | -1): Paise {
  const big = direction === 1 ? price >= PRICE.bigFrom : price > PRICE.bigFrom;
  return Math.min(PRICE.max, Math.max(PRICE.min, price + direction * (big ? PRICE.bigStep : PRICE.step)));
}

/** A year of a bubble as the goal: "1.8" "trips to Goa", or "45%" "of a scooter". Rounded down, never up. */
export function goalTimes(yearly: Paise, kind: GoalKind, price: Paise): { count: string; unit: string } {
  const goal = GOALS[kind];
  if (yearly < price) return { count: `${Math.floor((yearly * 100) / price)}%`, unit: `of a ${goal.one}` };
  const tenths = Math.floor((yearly * 10) / price);
  return { count: String(tenths / 10), unit: tenths === 10 ? goal.one : goal.many };
}

/** Months until `price` is paid for, rounded up. 0 with nothing set free. */
export const monthsToGoal = (price: Paise, monthly: Paise): number => (monthly <= 0 ? 0 : Math.ceil(price / monthly));

/** The month the goal is reached: the `months`th one, counting `firstMonth`. A period key holds four digits of year, so it stops at 9999. */
export function goalMonth(firstMonth: PeriodKey, months: number): PeriodKey {
  const [year, month] = firstMonth.split('-').map(Number);
  const at = Math.min(year * 12 + month - 1 + Math.max(0, months - 1), 9999 * 12 + 11);
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}`;
}
