import type { CategoryTag } from '@/types/ledger';

import { tagForMcc } from './categories';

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
  ...['4111', '4112', '4121', '4131', '4582', '4722', '4784', '5541', '5542', '7523', '3000', '3150', '3299'].map((c) => ['travel', c] as [CategoryTag, string]),
  ...['5137', '5262', '5311', '5331', '5651', '5691', '5732', '5977', '5999'].map((c) => ['shopping', c] as [CategoryTag, string]),
  ...['4814', '4899', '4900'].map((c) => ['bills', c] as [CategoryTag, string]),
  ...['5912', '8011', '8021', '8062', '8071', '8099'].map((c) => ['health', c] as [CategoryTag, string]),
];

describe('tagForMcc: SPEC table', () => {
  it.each(SPEC_TABLE.map(([tag, mcc]) => ({ case: `${mcc} is ${tag}`, mcc, expected: tag })))('$case', ({ mcc, expected }) => {
    expect(tagForMcc(mcc)).toBe(expected);
  });
});
