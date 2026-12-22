import type { CategoryTag, Wallet } from '@/types/ledger';

import { BRAND_WORDS, brandRules, knownWallet, type KnownWallet, suggestWallet, tagForMcc, tagForPayee, type WalletSuggestion } from './categories';

// SPEC.md section 6: category code to tag table
describe('tagForMcc', () => {
  it.each<{ case: string; mcc: string | null; expected: CategoryTag | null }>([
    { case: 'restaurant is food', mcc: '5812', expected: 'food' },
    { case: 'fast food is food', mcc: '5814', expected: 'food' },
    { case: 'grocery store', mcc: '5411', expected: 'groceries' },
    { case: 'misc food store is groceries', mcc: '5499', expected: 'groceries' },
    { case: 'cinema is entertainment', mcc: '7832', expected: 'entertainment' },
    { case: 'digital goods is entertainment', mcc: '5818', expected: 'entertainment' },
    { case: 'taxi is travel', mcc: '4121', expected: 'travel' },
    { case: 'fuel is travel', mcc: '5541', expected: 'travel' },
    { case: 'airline range start 3000 is travel', mcc: '3000', expected: 'travel' },
    { case: 'airline range end 3299 is travel', mcc: '3299', expected: 'travel' },
    { case: 'one below the airline range', mcc: '2999', expected: null },
    { case: 'one past the airline range (hotels)', mcc: '3300', expected: null },
    { case: 'department store is shopping', mcc: '5311', expected: 'shopping' },
    { case: 'misc retail is shopping', mcc: '5999', expected: 'shopping' },
    { case: 'personal code 0000 never suggests', mcc: '0000', expected: null },
    { case: 'small-merchant code 7407 never suggests', mcc: '7407', expected: null },
    { case: 'missing code never suggests', mcc: null, expected: null },
    { case: 'empty code', mcc: '', expected: null },
    { case: 'surrounding spaces are ignored', mcc: ' 5812 ', expected: 'food' },
    { case: 'unknown code', mcc: '8999', expected: null },
    { case: 'non-numeric code', mcc: '58a2', expected: null },
    { case: 'five digits', mcc: '05812', expected: null },
  ])('$case', ({ mcc, expected }) => {
    expect(tagForMcc(mcc)).toBe(expected);
  });
});

// SPEC.md section 6: every code in the tag table, copied from the SPEC so a typo in categories.ts fails a row
const SPEC_TABLE: [CategoryTag, string][] = [
  ...['5812', '5813', '5814'].map((c) => ['food', c] as [CategoryTag, string]),
  ...['5411', '5422', '5441', '5451', '5462', '5499'].map((c) => ['groceries', c] as [CategoryTag, string]),
  ...['7832', '7841', '7922', '7929', '7991', '7996', '7999', '5815', '5816', '5817', '5818'].map((c) => ['entertainment', c] as [CategoryTag, string]),
  ...['4111', '4121', '4131', '5541', '5542', '4582', '3000', '3150', '3299'].map((c) => ['travel', c] as [CategoryTag, string]),
  ...['5311', '5651', '5691', '5732', '5999'].map((c) => ['shopping', c] as [CategoryTag, string]),
];

describe('tagForMcc: SPEC table', () => {
  it.each(SPEC_TABLE.map(([tag, mcc]) => ({ case: `${mcc} is ${tag}`, mcc, expected: tag })))('$case', ({ mcc, expected }) => {
    expect(tagForMcc(mcc)).toBe(expected);
  });
});

const wallet = (id: string, fields: Partial<Wallet> = {}): Wallet => ({
  id,
  name: id,
  icon: '*',
  colorKey: 'lavender',
  categoryTag: null,
  monthlyAmount: 100000,
  unusedMoney: 'expire',
  period: 'monthly',
  isSystem: false,
  sortOrder: 0,
  archivedAt: null,
  ...fields,
});

const OTHER = wallet('other', { name: 'Other', isSystem: true, monthlyAmount: 0, sortOrder: 99 });
/** Edit wallet lets the person give Other a category. */
const TAGGED_OTHER = wallet('other', { name: 'Other', isSystem: true, monthlyAmount: 0, categoryTag: 'food', sortOrder: -5 });
const FOOD = wallet('food', { categoryTag: 'food', sortOrder: 0 });
const FUN = wallet('fun', { categoryTag: 'entertainment', sortOrder: 1 });
const SNACKS = wallet('snacks', { categoryTag: 'food', sortOrder: 2 });
const OLD_FOOD = wallet('old-food', { categoryTag: 'food', sortOrder: -1, archivedAt: '2026-11-01T00:00:00.000Z' });
const WALLETS = [FOOD, FUN, SNACKS, OTHER];

// SPEC.md section 6: suggestion order (brand, then category code, else nothing). bapp keeps no
// merchant memory and never preselects "Other": no guess means the person picks.
describe('suggestWallet', () => {
  type Row = { case: string; wallets: Wallet[]; mcc: string | null; name?: string; upiId?: string; expected: WalletSuggestion | null };
  it.each<Row>([
    { case: 'code picks the wallet with that tag', wallets: WALLETS, mcc: '7832', expected: { walletId: 'fun', reason: 'category' } },
    { case: 'two wallets share a tag: lowest sort order wins', wallets: [SNACKS, OTHER, FOOD], mcc: '5812', expected: { walletId: 'food', reason: 'category' } },
    { case: 'archived tagged wallet is never suggested', wallets: [OLD_FOOD, FUN, OTHER], mcc: '5812', expected: null },
    { case: 'known code with no wallet for its tag suggests nothing', wallets: WALLETS, mcc: '4121', expected: null },
    { case: '0000 suggests nothing', wallets: WALLETS, mcc: '0000', expected: null },
    { case: '7407 suggests nothing', wallets: WALLETS, mcc: '7407', expected: null },
    { case: 'missing code suggests nothing', wallets: WALLETS, mcc: null, expected: null },
    { case: 'no wallets at all is null', wallets: [], mcc: '5812', expected: null },
    { case: 'brand in the name, no code', wallets: WALLETS, mcc: null, name: 'SWIGGY LIMITED', expected: { walletId: 'food', reason: 'brand' } },
    { case: 'brand in the UPI ID, small-merchant code', wallets: WALLETS, mcc: '7407', upiId: 'bookmyshow@icici', expected: { walletId: 'fun', reason: 'brand' } },
    { case: 'brand wins over the code', wallets: WALLETS, mcc: '5812', name: 'PVR INOX', expected: { walletId: 'fun', reason: 'brand' } },
    { case: 'brand with no wallet for its tag is not placed by its code: Instamart is not Food', wallets: WALLETS, mcc: '5812', name: 'SWIGGY INSTAMART', expected: null },
    { case: 'unknown shop name uses the code', wallets: WALLETS, mcc: '5812', name: 'Sharma Tea Stall', expected: { walletId: 'food', reason: 'category' } },
    { case: 'Other tagged Food is still never suggested by a code', wallets: [TAGGED_OTHER], mcc: '5812', expected: null },
    { case: 'Other tagged Food is still never suggested by a brand', wallets: [TAGGED_OTHER], mcc: null, name: 'Zomato', expected: null },
    { case: 'Other tagged Food gives way to a later Food wallet', wallets: [TAGGED_OTHER, FOOD], mcc: '5812', expected: { walletId: 'food', reason: 'category' } },
    { case: 'brand whose only wallet is archived is not placed by its code', wallets: [OLD_FOOD, FUN], mcc: '7832', name: 'Zomato', expected: null },
    { case: 'brand picks the lowest sort order too', wallets: [SNACKS, FOOD], mcc: null, name: 'Zomato', expected: { walletId: 'food', reason: 'brand' } },
  ])('$case', ({ wallets, mcc, name = null, upiId = 'q123@ybl', expected }) => {
    expect(suggestWallet({ wallets, mcc, payeeName: name, payeeUpiId: upiId })).toEqual(expected);
  });
});

// SPEC.md section 5, payments made outside bapp: brand words table, copied from the SPEC so a typo fails a row
const SPEC_BRANDS: [CategoryTag, string[]][] = [
  ['groceries', ['instamart', 'blinkit', 'zepto', 'bigbasket', 'dmart', 'jiomart', 'grofers']],
  ['food', ['swiggy', 'zomato', 'eatsure', 'dominos', 'mcdonalds', 'starbucks', 'kfc']],
  ['travel', ['uber', 'olacabs', 'rapido', 'irctc', 'redbus', 'makemytrip', 'goibibo', 'indigo', 'iocl', 'indianoil', 'bpcl', 'hpcl', 'fastag']],
  ['shopping', ['amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'tatacliq']],
  ['entertainment', ['bookmyshow', 'netflix', 'spotify', 'hotstar', 'jiohotstar', 'pvr', 'inox', 'district']],
];

describe('BRAND_WORDS: SPEC table', () => {
  it('lists every word in SPEC order', () => {
    expect(BRAND_WORDS).toEqual(SPEC_BRANDS.flatMap(([tag, words]) => words.map((word) => ({ word, tag }))));
  });
});

// SPEC.md section 5: brand match rules (whole word, prefix for 5+ letters, name or UPI ID before @, first brand wins)
describe('tagForPayee', () => {
  it.each<{ case: string; name: string | null; upiId: string | null; expected: CategoryTag | null }>([
    { case: 'brand in the payee name', name: 'SWIGGY LIMITED', upiId: null, expected: 'food' },
    { case: 'brand in the UPI ID before @', name: null, upiId: 'zomato-order@hdfcbank', expected: 'food' },
    { case: 'brand word starts a longer UPI token (5+ letters)', name: null, upiId: 'swiggyupi@axisbank', expected: 'food' },
    { case: 'short word (under 5 letters) must match whole: uberx is not uber', name: null, upiId: 'uberx@icici', expected: null },
    { case: 'short word matches as a whole word', name: 'UBER INDIA', upiId: null, expected: 'travel' },
    { case: 'three-letter word matches whole', name: 'KFC KORAMANGALA', upiId: null, expected: 'food' },
    { case: 'short word inside another word does not match', name: 'PVRL TRADERS', upiId: null, expected: null },
    { case: 'word inside, not at the start, does not match', name: 'MYSWIGGY', upiId: null, expected: null },
    { case: 'bank handle after @ is ignored', name: null, upiId: 'tea@amazon', expected: null },
    { case: 'case is ignored', name: 'Zepto Marketplace', upiId: null, expected: 'groceries' },
    { case: 'Swiggy Instamart is groceries: first brand wins', name: 'SWIGGY INSTAMART', upiId: null, expected: 'groceries' },
    { case: 'name checked with UPI ID too', name: 'SHARMA TEA', upiId: 'bookmyshow@icici', expected: 'entertainment' },
    { case: 'small-shop QR ID says nothing', name: null, upiId: 'q123456789@ybl', expected: null },
    { case: 'personal UPI ID says nothing', name: 'RAHUL SHARMA', upiId: 'rahul@okicici', expected: null },
    { case: 'no name and no UPI ID', name: null, upiId: null, expected: null },
    { case: 'empty strings', name: '', upiId: '', expected: null },
    { case: 'punctuation splits words', name: 'IRCTC-E-TICKETING', upiId: null, expected: 'travel' },
  ])('$case', ({ name, upiId, expected }) => {
    expect(tagForPayee(name, upiId)).toBe(expected);
  });
});

const GROCERY = wallet('grocery', { categoryTag: 'groceries', sortOrder: 3 });

// SPEC.md section 5: the outside-payment wallet is the brand's, never an earlier choice. Never Other by default.
describe('knownWallet', () => {
  it.each<{ case: string; wallets: Wallet[]; name: string | null; upiId: string | null; expected: KnownWallet | null }>([
    { case: 'brand picks the wallet with that tag', wallets: WALLETS, name: 'ZOMATO', upiId: null, expected: { walletId: 'food', reason: 'brand' } },
    { case: 'two wallets share the tag: lowest sort order', wallets: [SNACKS, FOOD, OTHER], name: 'ZOMATO', upiId: null, expected: { walletId: 'food', reason: 'brand' } },
    { case: 'archived tagged wallet is skipped', wallets: [OLD_FOOD, OTHER], name: 'ZOMATO', upiId: null, expected: null },
    { case: 'brand with no wallet for its tag is unknown, not Other', wallets: WALLETS, name: 'UBER', upiId: null, expected: null },
    { case: 'unknown merchant is null, not Other', wallets: WALLETS, name: null, upiId: 'q123456@ybl', expected: null },
    { case: 'groceries brand to a groceries wallet', wallets: [...WALLETS, GROCERY], name: 'BLINKIT', upiId: null, expected: { walletId: 'grocery', reason: 'brand' } },
    { case: 'no wallets', wallets: [], name: 'ZOMATO', upiId: 'a@b', expected: null },
  ])('$case', ({ wallets, name, upiId, expected }) => {
    expect(knownWallet({ wallets, payeeName: name, payeeUpiId: upiId })).toEqual(expected);
  });
});

// SPEC.md section 5: the card's brand words, resolved to active wallets in brand order. A word whose
// tag has no wallet stays in the list with a null wallet, so it still wins over later words.
const wordsTo = (tag: CategoryTag, walletId: string | null) =>
  SPEC_BRANDS.find(([t]) => t === tag)![1].map((word) => ({ word, walletId }));
const allWords = (to: Partial<Record<CategoryTag, string>>) => SPEC_BRANDS.flatMap(([tag]) => wordsTo(tag, to[tag] ?? null));

describe('brandRules', () => {
  it.each<{ case: string; wallets: Wallet[]; expected: { word: string; walletId: string | null }[] }>([
    { case: 'no wallets: every word, no wallet', wallets: [], expected: allWords({}) },
    { case: 'only untagged wallets', wallets: [OTHER], expected: allWords({}) },
    { case: 'archived tagged wallet gives no wallet', wallets: [OLD_FOOD], expected: allWords({}) },
    { case: 'food wallet gets every food word, in order', wallets: [FOOD, OTHER], expected: allWords({ food: 'food' }) },
    { case: 'groceries words come before food words', wallets: [FOOD, GROCERY], expected: allWords({ groceries: 'grocery', food: 'food' }) },
    { case: 'shared tag resolves to the lowest sort order', wallets: [SNACKS, FOOD], expected: allWords({ food: 'food' }) },
    {
      case: 'no groceries wallet: instamart stays first with no wallet, so Swiggy Instamart is not Food',
      wallets: [FOOD],
      expected: [...wordsTo('groceries', null), ...wordsTo('food', 'food'), ...wordsTo('travel', null), ...wordsTo('shopping', null), ...wordsTo('entertainment', null)],
    },
  ])('$case', ({ wallets, expected }) => {
    expect(brandRules(wallets)).toEqual(expected);
  });
});
