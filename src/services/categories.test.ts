import type { CategoryTag, Wallet } from '@/types/ledger';
import type { MerchantMemory } from '@/types/payments';

import { suggestWallet, tagForMcc, type WalletSuggestion } from './categories';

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
const FOOD = wallet('food', { categoryTag: 'food', sortOrder: 0 });
const FUN = wallet('fun', { categoryTag: 'entertainment', sortOrder: 1 });
const SNACKS = wallet('snacks', { categoryTag: 'food', sortOrder: 2 });
const OLD_FOOD = wallet('old-food', { categoryTag: 'food', sortOrder: -1, archivedAt: '2026-11-01T00:00:00.000Z' });
const WALLETS = [FOOD, FUN, SNACKS, OTHER];
const memory = (walletId: string): MerchantMemory => ({ upiId: 'tea@okaxis', walletId, lastName: 'Tea' });

// SPEC.md section 6: suggestion order (memory, category code, Other) and section 12 (archived wallet with memory)
describe('suggestWallet', () => {
  it.each<{ case: string; wallets: Wallet[]; memory: MerchantMemory | null; mcc: string | null; expected: WalletSuggestion | null }>([
    { case: 'memory wins over the category code', wallets: WALLETS, memory: memory('fun'), mcc: '5812', expected: { walletId: 'fun', reason: 'memory' } },
    { case: 'memory can point at Other', wallets: WALLETS, memory: memory('other'), mcc: '5812', expected: { walletId: 'other', reason: 'memory' } },
    { case: 'archived memory wallet is skipped for the code', wallets: [...WALLETS, OLD_FOOD], memory: memory('old-food'), mcc: '7832', expected: { walletId: 'fun', reason: 'category' } },
    { case: 'deleted memory wallet is skipped', wallets: WALLETS, memory: memory('gone'), mcc: null, expected: { walletId: 'other', reason: 'other' } },
    { case: 'code picks the wallet with that tag', wallets: WALLETS, memory: null, mcc: '7832', expected: { walletId: 'fun', reason: 'category' } },
    { case: 'two wallets share a tag: lowest sort order wins', wallets: [SNACKS, OTHER, FOOD], memory: null, mcc: '5812', expected: { walletId: 'food', reason: 'category' } },
    { case: 'archived tagged wallet is never suggested', wallets: [OLD_FOOD, FUN, OTHER], memory: null, mcc: '5812', expected: { walletId: 'other', reason: 'other' } },
    { case: 'known code with no wallet for its tag falls to Other', wallets: WALLETS, memory: null, mcc: '4121', expected: { walletId: 'other', reason: 'other' } },
    { case: '0000 falls to Other', wallets: WALLETS, memory: null, mcc: '0000', expected: { walletId: 'other', reason: 'other' } },
    { case: '7407 falls to Other', wallets: WALLETS, memory: null, mcc: '7407', expected: { walletId: 'other', reason: 'other' } },
    { case: 'missing code falls to Other', wallets: WALLETS, memory: null, mcc: null, expected: { walletId: 'other', reason: 'other' } },
    { case: 'no Other wallet and no match is null', wallets: [FOOD], memory: null, mcc: null, expected: null },
    { case: 'no wallets at all is null', wallets: [], memory: memory('food'), mcc: '5812', expected: null },
  ])('$case', ({ wallets, memory: mem, mcc, expected }) => {
    expect(suggestWallet({ wallets, memory: mem, mcc })).toEqual(expected);
  });
});
