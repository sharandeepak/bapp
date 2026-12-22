import { CATEGORY_TAGS, type CategoryTag, type Wallet } from '@/types/ledger';

import { cardShops, type Confidence, shopKind, suggest, type Suggestion } from './index';
import { COMPANY_WORDS, NOT_SHOPS, SHOPS } from './shops';

type KindRow = { case: string; name?: string; upiId?: string; code?: string; tag: CategoryTag | null; confidence: Confidence };

// SPEC.md section 5, "Which kind of shop": the order of evidence and what each level needs.
describe('shopKind', () => {
  it.each<KindRow>([
    // A shop's name.
    { case: 'Swiggy is food', name: 'SWIGGY LIMITED', tag: 'food', confidence: 'sure' },
    { case: 'Uber is transport', name: 'UBER INDIA SYSTEMS PVT LTD', tag: 'travel', confidence: 'sure' },
    { case: 'Swiggy Instamart is groceries', name: 'SWIGGY INSTAMART', tag: 'groceries', confidence: 'sure' },
    { case: 'Airtel is bills', name: 'AIRTEL', tag: 'bills', confidence: 'sure' },
    { case: 'Apollo Pharmacy is health', name: 'Apollo Pharmacy', tag: 'health', confidence: 'sure' },
    { case: 'Netflix is entertainment', upiId: 'netflixupi.payu@hdfcbank', tag: 'entertainment', confidence: 'sure' },
    { case: 'Amazon is shopping', name: 'AMAZON INDIA', tag: 'shopping', confidence: 'sure' },
    { case: 'fuel is transport', name: 'HP PETROL PUMP', tag: 'travel', confidence: 'sure' },
    // Legal names on bank messages.
    { case: 'Bundl Technologies is Swiggy', name: 'BUNDL TECHNOLOGIES PRIVATE LIMITED', tag: 'food', confidence: 'sure' },
    { case: 'Eternal Limited is Zomato', name: 'ETERNAL LIMITED', tag: 'food', confidence: 'sure' },
    { case: 'ANI Technologies is Ola', name: 'ANI TECHNOLOGIES', tag: 'travel', confidence: 'sure' },
    { case: 'Roppen Transportation is Rapido', name: 'ROPPEN TRANSPORTATION SERVICES', tag: 'travel', confidence: 'sure' },
    { case: 'Avenue Supermarts is DMart', name: 'AVENUE SUPERMARTS LTD', tag: 'groceries', confidence: 'sure' },
    // A longer name is more exact.
    { case: 'Amazon Fresh is groceries', name: 'Amazon Fresh', tag: 'groceries', confidence: 'sure' },
    { case: 'Amazon Prime Video is entertainment', name: 'Amazon Prime Video', tag: 'entertainment', confidence: 'sure' },
    { case: 'IndiGo alone is transport', name: 'IndiGo', tag: 'travel', confidence: 'sure' },
    { case: 'Indigo Paints is shopping', name: 'Indigo Paints', tag: 'shopping', confidence: 'sure' },
    { case: 'PVR alone is entertainment', name: 'PVR LIMITED', tag: 'entertainment', confidence: 'sure' },
    // How banks and shops print a name.
    { case: 'D MART in two words', name: 'D MART READY', tag: 'groceries', confidence: 'sure' },
    { case: 'V Mart in two words', name: 'V-MART RETAIL LTD', tag: 'shopping', confidence: 'sure' },
    { case: 'an apostrophe printed as a space', name: 'DOMINO S PIZZA', tag: 'food', confidence: 'sure' },
    { case: 'Tata 1mg in three words', name: 'TATA 1 MG', tag: 'health', confidence: 'sure' },
    { case: 'a shop in the plural', name: 'APOLLO HOSPITALS ENTERPRISE LTD', tag: 'health', confidence: 'sure' },
    { case: 'a metro rail company', name: 'DELHI METRO RAIL CORPORATION', tag: 'travel', confidence: 'sure' },
    { case: 'Amazon Pharmacy is health', name: 'Amazon Pharmacy', tag: 'health', confidence: 'sure' },
    { case: 'a first name that is also a shop, as the whole name', name: 'TANISHQ', tag: 'shopping', confidence: 'sure' },
    // Looks like a shop, is not one.
    { case: 'District Cooperative Bank is a bank', name: 'District Cooperative Bank', tag: null, confidence: 'none' },
    { case: 'Airtel Payments Bank is a bank', name: 'Airtel Payments Bank', tag: null, confidence: 'none' },
    { case: 'Chaitanya is not chai', name: 'Chaitanya Kumar', tag: null, confidence: 'none' },
    { case: 'Kiran is not kirana', name: 'Kiran Rao', tag: null, confidence: 'none' },
    { case: 'D Martin is not DMart', name: 'D Martin', tag: null, confidence: 'none' },
    { case: 'V Martin is not V-Mart', name: 'V Martin', tag: null, confidence: 'none' },
    { case: 'P V R Rao is not PVR', name: 'P V R Rao', tag: null, confidence: 'none' },
    { case: 'a first name that is also a shop needs the whole name', name: 'Raymond Dsouza', tag: null, confidence: 'none' },
    { case: 'hotel is too vague', name: 'Sri Krishna Hotel', tag: null, confidence: 'none' },
    { case: 'enterprises is too vague', name: 'Ravi Enterprises', tag: null, confidence: 'none' },
    { case: 'medical college is not a pharmacy', name: 'City Medical College', tag: null, confidence: 'none' },
    // The QR's code.
    { case: 'a code is a guess', name: 'Sharma Bhavan', code: '5812', tag: 'food', confidence: 'likely' },
    { case: 'a shop name beats the code', name: 'SWIGGY INSTAMART', code: '5812', tag: 'groceries', confidence: 'sure' },
    { case: 'the code beats a shop-type word', name: 'Tea Tree Clinic', code: '8011', tag: 'health', confidence: 'likely' },
    { case: 'the code still counts for a payee that is not a shop name', name: 'City Medical College', code: '8062', tag: 'health', confidence: 'likely' },
    { case: 'a small-merchant code falls through to the word', name: 'Sharma Tea Stall', code: '7407', tag: 'food', confidence: 'likely' },
    // A shop-type word.
    { case: 'tea stall is food', name: 'Sharma Tea Stall', tag: 'food', confidence: 'likely' },
    { case: 'kirana is groceries', name: 'Ravi Kirana', tag: 'groceries', confidence: 'likely' },
    { case: 'medicals is health', name: 'Sri Sai Medicals', tag: 'health', confidence: 'likely' },
    { case: 'two kinds of words say nothing', name: 'Medical and Tea', tag: null, confidence: 'none' },
    // Nothing to read.
    { case: 'small-shop QR ID', upiId: 'paytmqr5abc@paytm', tag: null, confidence: 'none' },
    { case: 'person', name: 'RAHUL SHARMA', upiId: 'rahul@okicici', tag: null, confidence: 'none' },
    { case: 'no name, UPI ID or code', tag: null, confidence: 'none' },
  ])('$case', ({ name = null, upiId = null, code = null, tag, confidence }) => {
    expect(shopKind({ name, upiId, code })).toMatchObject({ tag, confidence });
  });
});

// A shop bapp is sure of is added to a wallet with no tap, so a person or another business must never be one.
describe('shopKind: never sure', () => {
  it.each<{ case: string; names: string[] }>([
    {
      case: 'a first name or surname that is also a shop, with another name',
      names: ['Tanishq Sharma', 'Ratnadeep Patil', 'Poorvika Gowda', 'Behrouz Irani', 'Nayara Shah', 'Satnam Singh Namdhari', 'Clovia Fernandes', 'Raymond Dsouza', 'Barista Kumar'],
    },
    { case: 'a name that starts like a shop', names: ['Vijay Nandoskar', 'Gaanavi Rao', 'Sagar Ratnaparkhi', 'D Martin', 'V Martin'] },
    { case: 'a name and an initial that spell a shop', names: ['Anjappa R', 'Giri A S', 'Levi S', 'Khadim S', 'Wendy S', 'Nando S', 'Agarwal S', 'Dr Agarwal S', 'Amu L', 'P Uma', 'A Avin', 'C Roma', 'A Goda', 'P V R'] },
    {
      case: 'another business with a longer word',
      names: ['Hyderabad Metropolitan Water Supply', 'Delhi Metropolitan Education', 'Max Hospitality Services', 'Alliance Aircon Services', 'District Appellate Authority', 'Indian Oilseeds Corporation', 'Wonderland Toys', 'Burger Kingdom'],
    },
    {
      case: 'another business with everyday words',
      names: ['Cloud Nine Cafe', 'One Plus Medicals', 'West Side Bar', 'Rainbow Children Academy', 'Sri Sai Car Body Shop', 'Smart Point Mobiles', 'Sky Zone Travels', 'Naturals', 'Nilgiris Mountain Railway', 'Redcliffe School'],
    },
  ])('$case', ({ names }) => {
    expect(names.filter((name) => shopKind({ name, upiId: null, code: null }).confidence === 'sure')).toEqual([]);
  });
});

const wallet = (id: string, fields: Partial<Wallet> = {}): Wallet => ({
  id, name: id, icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 100000, unusedMoney: 'expire',
  period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null, ...fields,
});
const OTHER = wallet('other', { isSystem: true, monthlyAmount: 0, sortOrder: 99 });
/** Edit wallet lets the person give Other a category. */
const TAGGED_OTHER = wallet('other', { isSystem: true, monthlyAmount: 0, categoryTag: 'food', sortOrder: -5 });
const FOOD = wallet('food', { categoryTag: 'food' });
const FUN = wallet('fun', { categoryTag: 'entertainment', sortOrder: 1 });
const SNACKS = wallet('snacks', { categoryTag: 'food', sortOrder: 2 });
const OLD_FOOD = wallet('old-food', { categoryTag: 'food', sortOrder: -1, archivedAt: '2026-11-01T00:00:00.000Z' });
const WALLETS = [FOOD, FUN, SNACKS, OTHER];

// SPEC.md section 6: the wallet for the kind. No wallet means the person picks; "Other" is never named.
describe('suggest', () => {
  it.each<{ case: string; wallets: Wallet[]; name?: string; code?: string; expected: Partial<Suggestion> }>([
    { case: 'a shop name', wallets: WALLETS, name: 'Zomato', expected: { walletId: 'food', confidence: 'sure', reason: 'brand' } },
    { case: 'a code', wallets: WALLETS, code: '7832', expected: { walletId: 'fun', confidence: 'likely', reason: 'code' } },
    { case: 'a shop-type word', wallets: WALLETS, name: 'Sharma Tea Stall', expected: { walletId: 'food', confidence: 'likely', reason: 'word' } },
    { case: 'nothing known', wallets: WALLETS, expected: { walletId: null, confidence: 'none', reason: 'unknown' } },
    { case: 'known kind with no wallet keeps the tag', wallets: WALLETS, name: 'Uber', expected: { tag: 'travel', walletId: null, confidence: 'sure' } },
    { case: 'Instamart with no groceries wallet is not placed in Food by its code', wallets: WALLETS, name: 'Swiggy Instamart', code: '5812', expected: { tag: 'groceries', walletId: null } },
    { case: 'two wallets share a tag: lowest sort order', wallets: [SNACKS, OTHER, FOOD], name: 'Zomato', expected: { walletId: 'food' } },
    { case: 'archived wallet is never named', wallets: [OLD_FOOD, OTHER], name: 'Zomato', expected: { walletId: null } },
    { case: 'Other with a food tag is never named by a shop', wallets: [TAGGED_OTHER], name: 'Zomato', expected: { walletId: null } },
    { case: 'Other with a food tag is never named by a code', wallets: [TAGGED_OTHER], code: '5812', expected: { walletId: null } },
    { case: 'no wallets', wallets: [], name: 'Zomato', expected: { walletId: null } },
  ])('$case', ({ wallets, name = null, code = null, expected }) => {
    expect(suggest({ name, upiId: 'q123@ybl', code }, wallets)).toMatchObject(expected);
  });
});

// SPEC.md section 5: the list the wallet card reads.
describe('cardShops', () => {
  it.each<{ case: string; wallets: Wallet[]; expected: (string | null)[] }>([
    { case: 'no wallets: every group, no wallet', wallets: [], expected: [null, null, null, null, null, null, null, null] },
    { case: 'each category with its wallet, the last group (not shops) with none', wallets: WALLETS, expected: ['food', null, 'fun', null, null, null, null, null] },
    { case: 'archived and system wallets are left out', wallets: [OLD_FOOD, TAGGED_OTHER], expected: [null, null, null, null, null, null, null, null] },
  ])('$case', ({ wallets, expected }) => {
    const shops = cardShops(wallets);
    expect(shops.map((s) => s.walletId)).toEqual(expected);
    expect(shops[0].brands).toContain('swiggy');
  });

  it('stays small enough to publish on every change', () => {
    expect(JSON.stringify(cardShops([])).length).toBeLessThan(20_000);
  });
});

// The list is written by hand, so these catch a slip in it.
describe('shop list', () => {
  const groups = [...CATEGORY_TAGS.map((tag) => ({ group: tag as string, terms: SHOPS[tag] })), { group: 'not shops', terms: NOT_SHOPS }];
  const all = groups.flatMap(({ group, terms }) => (['brands', 'names', 'words'] as const).flatMap((kind) => terms[kind].map((term) => ({ group, kind, term }))));

  it('every term is lower-case letters and digits with single spaces', () => {
    expect(all.filter(({ term }) => !/^[a-z0-9]+( [a-z0-9]+)*$/.test(term))).toEqual([]);
  });

  it('no term is listed twice', () => {
    const seen = new Set<string>();
    expect(all.filter(({ kind, term }) => {
      const key = `${kind === 'words' ? 'word' : 'shop'}:${term.replaceAll(' ', '')}`;
      return seen.has(key) || !seen.add(key);
    })).toEqual([]);
  });

  it('shop-type words are one word each', () => {
    expect(all.filter(({ kind, term }) => kind === 'words' && term.includes(' '))).toEqual([]);
  });

  it('a whole name does not end in a company word, which the match drops', () => {
    expect(all.filter(({ kind, term }) => kind === 'names' && COMPANY_WORDS.includes(term.split(' ').at(-1)!))).toEqual([]);
  });

  it('every shop in the list is found as its own category', () => {
    const wrong = CATEGORY_TAGS.flatMap((tag) => [...SHOPS[tag].brands, ...SHOPS[tag].names].filter((name) => shopKind({ name, upiId: null, code: null }).tag !== tag));
    expect(wrong).toEqual([]);
  });
});
