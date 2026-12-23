import { sampleSms } from '@/repositories/sms-inbox/samples';
import type { ParsedDebitSms } from '@/types/payments';

import {
  bubblesOf, canSqueeze, coinCount, EVEN_WEIGHTS, goalMonth, goalTimes, GOALS, GUESS, guessBubbles, guessLine, heavier, monthsToGoal, movedPicture, pictureBubbles, planWallets, setFree, squeeze, stepPrice, tooFewLine,
  type Cuts, type PlanBubble, type ShopMoves,
} from './set-free-plan';
import { spendingPicture } from './spending';
import { smsSignals } from './signal-readers';

const paid = (rupees: number, payeeName: string): ParsedDebitSms => ({ amount: rupees * 100, payeeName, payeeUpiId: null, upiRef: null });
const SAMPLE = spendingPicture(smsSignals(sampleSms('2026-12-23T05:00:00.000Z')));
const rows = (bubbles: PlanBubble[]) => bubbles.map((b) => [b.label, b.amount / 100]);
const bubble = (rupees: number, over: Partial<PlanBubble> = {}): PlanBubble => ({ key: 'food', label: 'Food', tag: 'food', amount: rupees * 100, shops: [], ...over });

// SPEC.md section 7, F1 step 1: the guess.
describe('coinCount', () => {
  it.each([
    { case: 'smallest guess', guess: GUESS.min, expected: 2 },
    { case: 'start', guess: GUESS.start, expected: 6 },
    { case: 'biggest guess', guess: GUESS.max, expected: 40 },
  ])('$case', ({ guess, expected }) => expect(coinCount(guess)).toBe(expected));
});

describe('guessLine', () => {
  it.each([
    { case: 'guessed too low', guess: 15000, total: 17240, expected: '₹2,240 got past you.' },
    { case: 'guessed too high', guess: 15000, total: 13657, expected: 'You guessed ₹1,343 too high.' },
    { case: 'exact', guess: 15000, total: 15000, expected: 'You guessed it exactly.' },
  ])('$case', ({ guess, total, expected }) => expect(guessLine(guess * 100, total * 100)).toBe(expected));
});

describe('tooFewLine', () => {
  it.each([
    { case: 'none', payments: 0, expected: "No payments in your SMS, so let's use your guess." },
    { case: 'one', payments: 1, expected: "Only 1 payment in your SMS, so let's use your guess." },
    { case: 'nine', payments: 9, expected: "Only 9 payments in your SMS, so let's use your guess." },
    { case: 'ten is enough', payments: 10, expected: null },
  ])('$case', ({ payments, expected }) => expect(tooFewLine(payments, 'SMS')).toBe(expected));
});

// SPEC.md section 7, F1: "Where does most of it go?".
describe('guessBubbles', () => {
  it.each<{ case: string; total: number; taps: Parameters<typeof heavier>[1][]; expected: number[] }>([
    { case: 'even, the remainder on the first', total: 15000, taps: [], expected: [2500, 2500, 2500, 2500, 2500, 2500] },
    { case: 'one tap doubles its share', total: 14000, taps: ['food'], expected: [4000, 2000, 2000, 2000, 2000, 2000] },
    { case: 'three taps is the most', total: 18000, taps: ['bills', 'bills', 'bills'], expected: [2000, 2000, 2000, 2000, 2000, 8000] },
    { case: 'a fourth tap starts over', total: 15000, taps: ['bills', 'bills', 'bills', 'bills'], expected: [2500, 2500, 2500, 2500, 2500, 2500] },
    { case: 'shares are whole ₹50s and add up', total: 13657, taps: [], expected: [2407, 2250, 2250, 2250, 2250, 2250] },
  ])('$case', ({ total, taps, expected }) => {
    const weights = taps.reduce(heavier, EVEN_WEIGHTS);
    const bubbles = guessBubbles(total * 100, weights);
    expect(bubbles.map((b) => b.label)).toEqual(['Food', 'Groceries', 'Transport', 'Shopping', 'Entertainment', 'Bills']);
    expect(bubbles.map((b) => b.amount / 100)).toEqual(expected);
  });
});

// SPEC.md section 7, F1: a shop moved to another category, or left out.
describe('movedPicture', () => {
  it.each<{ case: string; moves: ShopMoves; amount: number; payments: number; tag: string | null | undefined }>([
    { case: 'nothing moved', moves: {}, amount: 13657, payments: 19, tag: null },
    { case: 'not spending', moves: { 'rahul sharma': 'not-spending' }, amount: 12157, payments: 18, tag: undefined },
    { case: 'moved to a category', moves: { 'rahul sharma': 'bills' }, amount: 13657, payments: 19, tag: 'bills' },
    { case: 'a shop that is not there', moves: { nobody: 'food' }, amount: 13657, payments: 19, tag: null },
  ])('$case', ({ moves, amount, payments, tag }) => {
    const picture = movedPicture(SAMPLE, moves);
    expect([picture.amount / 100, picture.payments, picture.shops.find((s) => s.key === 'rahul sharma')?.tag]).toEqual([amount, payments, tag]);
  });
});

describe('pictureBubbles', () => {
  it('the made-up month, by category', () => {
    expect(rows(pictureBubbles(SAMPLE).bubbles)).toEqual([['Groceries', 3010], ['Bills', 2259], ['Food', 2030], ['Transport', 1970], ['Shopping', 1899], ['Health', 530], ['Everything else', 1959]]);
  });

  it.each<{ case: string; debits: ParsedDebitSms[]; by: string; expected: [string, number][] }>([
    { case: 'a category at 3% keeps its bubble', debits: [paid(50, 'Swiggy'), paid(47, 'Uber'), paid(3, 'Netflix')], by: 'category', expected: [['Food', 50], ['Transport', 47], ['Entertainment', 3]] },
    { case: 'one under 3% joins everything else', debits: [paid(500, 'Swiggy'), paid(471, 'Uber'), paid(29, 'Netflix')], by: 'category', expected: [['Food', 500], ['Transport', 471], ['Everything else', 29]] },
    { case: 'mostly unknown: shops', debits: [paid(500, 'Rahul Sharma'), paid(100, 'Swiggy')], by: 'shop', expected: [['Rahul Sharma', 500], ['Swiggy', 100]] },
    { case: 'nothing', debits: [], by: 'shop', expected: [] },
  ])('$case', ({ debits, by, expected }) => {
    const result = pictureBubbles(spendingPicture(debits));
    expect([result.by, rows(result.bubbles)]).toEqual([by, expected]);
  });
});

// Steps 4 and 6 always show categories, however few bapp knows: only a category becomes a wallet.
describe('bubblesOf', () => {
  it.each<{ case: string; debits: ParsedDebitSms[]; expected: [string, number][] | null }>([
    { case: 'one known category among unknown shops', debits: [paid(500, 'Rahul Sharma'), paid(100, 'Swiggy')], expected: [['Food', 100], ['Everything else', 500]] },
    { case: 'no category at all', debits: [paid(500, 'Rahul Sharma')], expected: null },
    { case: 'only one under 3%', debits: [paid(1000, 'Rahul Sharma'), paid(20, 'Swiggy')], expected: null },
  ])('$case', ({ debits, expected }) => {
    const bubbles = bubblesOf(spendingPicture(debits));
    expect(bubbles && rows(bubbles)).toEqual(expected);
  });
});

// SPEC.md section 7, F1 step 6: squeezing.
describe('squeeze', () => {
  const rest = bubble(1959, { key: 'REST', label: 'Everything else', tag: null });
  it.each<{ case: string; bubble: PlanBubble; before: number; can: boolean; after: number }>([
    { case: '₹100 at a time', bubble: bubble(2030), before: 0, can: true, after: 100 },
    { case: 'up to exactly 70%', bubble: bubble(1000), before: 600, can: true, after: 700 },
    { case: 'keeps at least 30%', bubble: bubble(1000), before: 700, can: false, after: 700 },
    { case: 'one rupee short of the next ₹100', bubble: bubble(999), before: 600, can: false, after: 600 },
    { case: 'too small to squeeze', bubble: bubble(142), before: 0, can: false, after: 0 },
    { case: 'everything else cannot be squeezed', bubble: rest, before: 0, can: false, after: 0 },
  ])('$case', ({ bubble: b, before, can, after }) => {
    const cuts: Cuts = before === 0 ? {} : { [b.key]: before * 100 };
    expect(canSqueeze(cuts, b)).toBe(can);
    expect(setFree(squeeze(cuts, b))).toBe(after * 100);
  });
});

describe('planWallets', () => {
  it('the worked example', () => {
    const bubbles = bubblesOf(SAMPLE)!;
    const wallets = planWallets(bubbles, { food: 500_00, shopping: 700_00 });
    expect(wallets.map((w) => [w.name, w.monthlyAmount / 100, w.categoryTag, w.unusedMoney])).toEqual([
      ['Groceries', 3000, 'groceries', 'expire'], ['Bills', 2250, 'bills', 'expire'], ['Food', 1500, 'food', 'expire'], ['Transport', 1950, 'travel', 'expire'], ['Shopping', 1150, 'shopping', 'expire'], ['Health', 500, 'health', 'expire'],
    ]);
  });

  it.each<{ case: string; bubbles: PlanBubble[]; expected: [string, number][] }>([
    { case: 'at least ₹50', bubbles: [bubble(20)], expected: [['Food', 50]] },
    { case: 'exactly on a ₹50', bubbles: [bubble(150)], expected: [['Food', 150]] },
    { case: 'no category: Food and Entertainment', bubbles: [bubble(500, { tag: null })], expected: [['Food', 1000], ['Entertainment', 500]] },
    { case: 'nothing at all', bubbles: [], expected: [['Food', 1000], ['Entertainment', 500]] },
  ])('$case', ({ bubbles, expected }) => {
    expect(planWallets(bubbles, {}).map((w) => [w.name, w.monthlyAmount / 100])).toEqual(expected);
  });
});

// SPEC.md section 7, F1 steps 5 to 7: the goal.
describe('goal', () => {
  it.each([
    { case: 'below ₹40,000: ₹1,000 up', price: 20000, direction: 1 as const, expected: 21000 },
    { case: 'up to ₹40,000', price: 39000, direction: 1 as const, expected: 40000 },
    { case: 'from ₹40,000: ₹5,000 up', price: 40000, direction: 1 as const, expected: 45000 },
    { case: 'down from ₹45,000', price: 45000, direction: -1 as const, expected: 40000 },
    { case: 'down from ₹40,000 is ₹1,000 again', price: 40000, direction: -1 as const, expected: 39000 },
    { case: 'not below ₹2,000', price: 2000, direction: -1 as const, expected: 2000 },
    { case: 'not above ₹3,00,000', price: 300000, direction: 1 as const, expected: 300000 },
  ])('stepPrice: $case', ({ price, direction, expected }) => expect(stepPrice(price * 100, direction)).toBe(expected * 100));

  it.each([
    { case: 'more than one, rounded down', yearly: 36120, kind: 'goa' as const, price: 20000, expected: ['1.8', 'trips to Goa'] },
    { case: 'exactly one', yearly: 20000, kind: 'goa' as const, price: 20000, expected: ['1', 'trip to Goa'] },
    { case: 'just over one', yearly: 20900, kind: 'goa' as const, price: 20000, expected: ['1', 'trip to Goa'] },
    { case: 'less than one: a share', yearly: 36120, kind: 'scooter' as const, price: 80000, expected: ['45%', 'of a scooter'] },
    { case: 'next to nothing', yearly: 100, kind: 'scooter' as const, price: 80000, expected: ['0%', 'of a scooter'] },
  ])('goalTimes: $case', ({ yearly, kind, price, expected }) => {
    const { count, unit } = goalTimes(yearly * 100, kind, price * 100);
    expect([count, unit]).toEqual(expected);
  });

  it.each([
    { case: 'the worked example', price: 20000, monthly: 1200, expected: 17 },
    { case: 'divides evenly', price: 20000, monthly: 2000, expected: 10 },
    { case: 'paid for in the first month', price: 2000, monthly: 5000, expected: 1 },
    { case: 'nothing set free', price: 20000, monthly: 0, expected: 0 },
  ])('monthsToGoal: $case', ({ price, monthly, expected }) => expect(monthsToGoal(price * 100, monthly * 100)).toBe(expected));

  it.each([
    { case: 'the worked example', months: 17, expected: '2028-05' },
    { case: 'one month: the first one', months: 1, expected: '2027-01' },
    { case: 'a full year', months: 12, expected: '2027-12' },
    { case: 'none: the first one', months: 0, expected: '2027-01' },
    { case: 'too far for a four-digit year: the last there is', months: 1_000_000_000_000, expected: '9999-12' },
  ])('goalMonth: $case', ({ months, expected }) => expect(goalMonth('2027-01', months)).toBe(expected));

  it('starts at the prices in the spec', () => {
    expect(Object.entries(GOALS).map(([kind, g]) => [kind, g.price / 100])).toEqual([['goa', 20000], ['ladakh', 30000], ['scooter', 80000], ['cushion', 40000]]);
  });
});
