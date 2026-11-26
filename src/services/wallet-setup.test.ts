import type { WalletInput } from '@/types/ledger';

import {
  canRemoveWalletDraft,
  checkWalletDraft,
  DEFAULT_WALLET_DRAFTS,
  draftAmountLabel,
  newWalletDraft,
  onboardingWalletInputs,
  removeWalletDraft,
  saveWalletDraft,
  type WalletDraft,
  walletOrderAfterMove,
} from './wallet-setup';

const FOOD = DEFAULT_WALLET_DRAFTS[0];
const FUN = DEFAULT_WALLET_DRAFTS[1];
const draft = (patch: Partial<WalletDraft>): WalletDraft => ({ ...FOOD, ...patch });

// SPEC.md F1 step 2: Food ₹1,000 and Entertainment ₹500 pre-filled.
describe('DEFAULT_WALLET_DRAFTS', () => {
  it('pre-fills Food ₹1,000 and Entertainment ₹500, both valid', () => {
    const result = onboardingWalletInputs(DEFAULT_WALLET_DRAFTS);
    expect(result).toEqual({
      ok: true,
      inputs: [
        { name: 'Food', icon: '🍜', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 100000, unusedMoney: 'expire' },
        { name: 'Entertainment', icon: '🎬', colorKey: 'apricot', categoryTag: 'entertainment', monthlyAmount: 50000, unusedMoney: 'carry' },
      ],
    });
  });
});

describe('newWalletDraft', () => {
  it.each<{ case: string; existing: WalletDraft[]; expected: Partial<WalletDraft> }>([
    { case: 'no drafts takes the first accent', existing: [], expected: { colorKey: 'lavender', name: '', amountText: '', categoryTag: null, unusedMoney: 'expire' } },
    { case: 'skips accents in use', existing: [...DEFAULT_WALLET_DRAFTS], expected: { colorKey: 'teal' } },
    {
      case: 'every accent in use falls back to lavender',
      existing: (['lavender', 'apricot', 'teal', 'lime', 'coral', 'sky', 'rose', 'sand'] as const).map((colorKey) => draft({ colorKey })),
      expected: { colorKey: 'lavender' },
    },
  ])('$case', ({ existing, expected }) => {
    expect(newWalletDraft(existing)).toMatchObject(expected);
  });
});

// design `onb-2`: "₹1,000 a month" on each tile.
describe('draftAmountLabel', () => {
  it.each<{ case: string; amountText: string; expected: string }>([
    { case: 'whole rupees', amountText: '1000', expected: '₹1,000 a month' },
    { case: 'lakh grouping', amountText: '150000', expected: '₹1,50,000 a month' },
    { case: 'paise kept', amountText: '99.5', expected: '₹99.50 a month' },
    { case: 'empty', amountText: '', expected: 'Set an amount' },
    { case: 'zero', amountText: '0', expected: 'Set an amount' },
    { case: 'not a number', amountText: 'abc', expected: 'Set an amount' },
  ])('$case', ({ amountText, expected }) => {
    expect(draftAmountLabel(draft({ amountText }))).toBe(expected);
  });
});

// SPEC.md F1 step 2 and F7: name, icon, colour, monthly amount, tag, expire or carry.
describe('checkWalletDraft', () => {
  it.each<{ case: string; draft: WalletDraft; others: WalletDraft[]; expected: { ok: true; input: Partial<WalletInput> } | { ok: false; message: string } }>([
    { case: 'valid draft', draft: FOOD, others: [], expected: { ok: true, input: { name: 'Food', monthlyAmount: 100000 } } },
    { case: 'name is trimmed', draft: draft({ name: '  Snacks  ' }), others: [], expected: { ok: true, input: { name: 'Snacks' } } },
    { case: 'amount with commas and rupee sign', draft: draft({ amountText: '₹1,500' }), others: [], expected: { ok: true, input: { monthlyAmount: 150000 } } },
    { case: 'amount with paise', draft: draft({ amountText: '10.25' }), others: [], expected: { ok: true, input: { monthlyAmount: 1025 } } },
    { case: 'no tag is allowed', draft: draft({ categoryTag: null }), others: [], expected: { ok: true, input: { categoryTag: null } } },
    { case: 'empty amount', draft: draft({ amountText: '' }), others: [], expected: { ok: false, message: 'Enter a monthly amount.' } },
    { case: 'zero amount', draft: draft({ amountText: '0' }), others: [], expected: { ok: false, message: 'Enter a monthly amount.' } },
    { case: 'negative amount', draft: draft({ amountText: '-5' }), others: [], expected: { ok: false, message: 'Enter a monthly amount.' } },
    { case: 'three decimals', draft: draft({ amountText: '1.005' }), others: [], expected: { ok: false, message: 'Enter a monthly amount.' } },
    { case: 'empty name', draft: draft({ name: '   ' }), others: [], expected: { ok: false, message: 'Give the wallet a name.' } },
    { case: '24 character name is the limit', draft: draft({ name: 'x'.repeat(24) }), others: [], expected: { ok: true, input: { name: 'x'.repeat(24) } } },
    { case: '25 character name is too long', draft: draft({ name: 'x'.repeat(25) }), others: [], expected: { ok: false, message: 'Keep the name to 24 characters.' } },
    { case: 'name Other is taken', draft: draft({ name: 'other' }), others: [], expected: { ok: false, message: 'You already have a wallet called other.' } },
    { case: 'duplicate name in any case', draft: draft({ name: 'FOOD' }), others: [FOOD], expected: { ok: false, message: 'You already have a wallet called FOOD.' } },
    { case: 'empty icon', draft: draft({ icon: ' ' }), others: [], expected: { ok: false, message: 'Pick an icon.' } },
  ])('$case', ({ draft: d, others, expected }) => {
    const result = checkWalletDraft(d, others);
    if (expected.ok) expect(result).toMatchObject(expected);
    else expect(result).toEqual(expected);
  });
});

describe('saveWalletDraft', () => {
  it.each<{ case: string; drafts: WalletDraft[]; index: number | null; edit: WalletDraft; expected: { ok: true; names: string[] } | { ok: false; message: string } }>([
    { case: 'edit keeps the place', drafts: [FOOD, FUN], index: 0, edit: draft({ name: 'Meals' }), expected: { ok: true, names: ['Meals', 'Entertainment'] } },
    { case: 'editing keeps its own name', drafts: [FOOD, FUN], index: 0, edit: FOOD, expected: { ok: true, names: ['Food', 'Entertainment'] } },
    { case: 'add goes last', drafts: [FOOD], index: null, edit: draft({ name: 'Travel' }), expected: { ok: true, names: ['Food', 'Travel'] } },
    { case: 'saved name is trimmed', drafts: [FOOD], index: null, edit: draft({ name: ' Travel ' }), expected: { ok: true, names: ['Food', 'Travel'] } },
    { case: 'add with a taken name fails', drafts: [FOOD, FUN], index: null, edit: draft({ name: 'entertainment' }), expected: { ok: false, message: 'You already have a wallet called entertainment.' } },
    { case: 'rename to another draft name fails', drafts: [FOOD, FUN], index: 1, edit: draft({ name: 'Food' }), expected: { ok: false, message: 'You already have a wallet called Food.' } },
    { case: 'an index past the end adds', drafts: [FOOD], index: 5, edit: draft({ name: 'Gym' }), expected: { ok: true, names: ['Food', 'Gym'] } },
  ])('$case', ({ drafts, index, edit, expected }) => {
    const result = saveWalletDraft(drafts, index, edit);
    if (expected.ok) {
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.drafts.map((d) => d.name)).toEqual(expected.names);
    } else expect(result).toEqual(expected);
  });
});

// SPEC.md F1: "At least one wallet besides Other."
describe('removeWalletDraft', () => {
  it.each<{ case: string; drafts: WalletDraft[]; index: number; expected: string[]; canRemove: boolean }>([
    { case: 'removes one of two', drafts: [FOOD, FUN], index: 0, expected: ['Entertainment'], canRemove: true },
    { case: 'the last wallet stays', drafts: [FOOD], index: 0, expected: ['Food'], canRemove: false },
    { case: 'an index out of range changes nothing', drafts: [FOOD, FUN], index: 2, expected: ['Food', 'Entertainment'], canRemove: true },
    { case: 'a negative index changes nothing', drafts: [FOOD, FUN], index: -1, expected: ['Food', 'Entertainment'], canRemove: true },
  ])('$case', ({ drafts, index, expected, canRemove }) => {
    expect(removeWalletDraft(drafts, index).map((d) => d.name)).toEqual(expected);
    expect(canRemoveWalletDraft(drafts)).toBe(canRemove);
  });
});

describe('onboardingWalletInputs', () => {
  it.each<{ case: string; drafts: WalletDraft[]; expected: { ok: true; count: number } | { ok: false; message: string } }>([
    { case: 'one wallet is enough', drafts: [FOOD], expected: { ok: true, count: 1 } },
    { case: 'no wallets', drafts: [], expected: { ok: false, message: 'Add at least one wallet besides Other.' } },
    { case: 'a bad amount names the wallet', drafts: [FOOD, draft({ name: 'Gym', amountText: '' })], expected: { ok: false, message: 'Gym: Enter a monthly amount.' } },
    { case: 'a nameless wallet', drafts: [draft({ name: '' })], expected: { ok: false, message: 'A wallet: Give the wallet a name.' } },
    { case: 'duplicate names', drafts: [FOOD, draft({ name: 'food' })], expected: { ok: false, message: 'food: You already have a wallet called food.' } },
  ])('$case', ({ drafts, expected }) => {
    const result = onboardingWalletInputs(drafts);
    if (expected.ok) expect(result.ok && result.inputs.length).toBe(expected.count);
    else expect(result).toEqual(expected);
  });
});

// SPEC.md section 8: Manage wallets reorder. "Other" stays last.
describe('walletOrderAfterMove', () => {
  const wallets = [
    { id: 'food', isSystem: false },
    { id: 'fun', isSystem: false },
    { id: 'travel', isSystem: false },
    { id: 'other', isSystem: true },
  ];
  it.each<{ case: string; id: string; to: number; expected: string[] }>([
    { case: 'down one', id: 'food', to: 1, expected: ['fun', 'food', 'travel', 'other'] },
    { case: 'to the top', id: 'travel', to: 0, expected: ['travel', 'food', 'fun', 'other'] },
    { case: 'past the end stays above Other', id: 'food', to: 9, expected: ['fun', 'travel', 'food', 'other'] },
    { case: 'Other cannot move', id: 'other', to: 0, expected: ['food', 'fun', 'travel', 'other'] },
    { case: 'unknown id keeps the order', id: 'gym', to: 0, expected: ['food', 'fun', 'travel', 'other'] },
  ])('$case', ({ id, to, expected }) => {
    expect(walletOrderAfterMove(wallets, id, to)).toEqual(expected);
  });
});
