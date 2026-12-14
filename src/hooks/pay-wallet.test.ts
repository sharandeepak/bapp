import { type PayWalletInput, type PayWalletSelection, selectPayWallet } from './pay-wallet';

const chips = ['food', 'travel', 'other'];
const base: PayWalletInput = { chipIds: chips, pickedId: null, preselectedId: 'food', suggestedId: 'food' };

// SPEC.md section 4 step 3 and section 6: the suggested wallet is preselected, a tap picks another,
// and a re-read after a hold or an SMS keeps the selection (architecture review: Pay chips).
describe('selectPayWallet', () => {
  it.each<{ case: string; input: Partial<PayWalletInput>; expected: PayWalletSelection }>([
    { case: 'loading: no chips selects nothing', input: { chipIds: [] }, expected: { walletId: null, picked: false, suggested: false } },
    { case: 'first read selects the suggestion', input: {}, expected: { walletId: 'food', picked: false, suggested: true } },
    {
      case: 'Other is selected when nothing else is suggested',
      input: { preselectedId: 'other', suggestedId: 'other' },
      expected: { walletId: 'other', picked: false, suggested: true },
    },
    {
      case: 'no suggestion and no Other selects nothing',
      input: { preselectedId: null, suggestedId: null },
      expected: { walletId: null, picked: false, suggested: false },
    },
    { case: 'a tapped chip wins over the suggestion', input: { pickedId: 'travel' }, expected: { walletId: 'travel', picked: true, suggested: false } },
    { case: 'tapping back to the suggestion still counts as a pick', input: { pickedId: 'food' }, expected: { walletId: 'food', picked: true, suggested: true } },
    {
      case: 'a re-read with a new suggestion keeps the first one selected',
      input: { suggestedId: 'travel' },
      expected: { walletId: 'food', picked: false, suggested: false },
    },
    {
      case: 'a re-read with a new suggestion keeps the tapped chip',
      input: { pickedId: 'other', suggestedId: 'travel' },
      expected: { walletId: 'other', picked: true, suggested: false },
    },
    {
      case: 'tapped chip archived: falls back to the first suggestion',
      input: { chipIds: ['food', 'other'], pickedId: 'travel' },
      expected: { walletId: 'food', picked: false, suggested: true },
    },
    {
      case: 'first suggestion archived: the latest suggestion takes over',
      input: { chipIds: ['travel', 'other'], suggestedId: 'other' },
      expected: { walletId: 'other', picked: false, suggested: true },
    },
    {
      case: 'every known wallet archived selects nothing',
      input: { chipIds: ['travel'], pickedId: 'other', suggestedId: 'other' },
      expected: { walletId: null, picked: false, suggested: false },
    },
    {
      case: 'first read had no suggestion: a later one is used',
      input: { preselectedId: null, suggestedId: 'food' },
      expected: { walletId: 'food', picked: false, suggested: true },
    },
    {
      case: 'a suggestion that is not a chip is not selected',
      input: { preselectedId: null, suggestedId: 'archived' },
      expected: { walletId: null, picked: false, suggested: false },
    },
  ])('$case', ({ input, expected }) => {
    expect(selectPayWallet({ ...base, ...input })).toEqual(expected);
  });
});
