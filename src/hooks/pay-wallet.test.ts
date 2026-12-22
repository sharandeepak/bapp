import type { StartPaymentResult, WalletQuote } from '@/services/payment-service';

import { createHoldGate, type PayAmount, type PayField, type PayWalletInput, type PayWalletSelection, missingField, readPayAmount, selectPayWallet, shownRead, visibleWallets, walletLine } from './pay-wallet';
import type { QueryState } from './use-service-query';

const wallets = ['food', 'travel', 'other'];
const base: PayWalletInput = { walletIds: wallets, pickedId: null, preselectedId: 'food', suggestedId: 'food' };

// SPEC.md section 4 step 3 and section 6: the suggested wallet is preselected, a tap picks another,
// and a re-read after a hold or an SMS keeps the selection (architecture review: Pay wallets).
describe('selectPayWallet', () => {
  it.each<{ case: string; input: Partial<PayWalletInput>; expected: PayWalletSelection }>([
    { case: 'loading: no wallets selects nothing', input: { walletIds: [] }, expected: { walletId: null, suggested: false } },
    { case: 'first read selects the suggestion', input: {}, expected: { walletId: 'food', suggested: true } },
    {
      case: 'no suggestion selects nothing, not Other',
      input: { preselectedId: null, suggestedId: null },
      expected: { walletId: null, suggested: false },
    },
    { case: 'a tapped wallet wins over the suggestion', input: { pickedId: 'travel' }, expected: { walletId: 'travel', suggested: false } },
    { case: 'tapping back to the suggestion says it is suggested again', input: { pickedId: 'food' }, expected: { walletId: 'food', suggested: true } },
    {
      case: 'a re-read with a new suggestion keeps the first one selected',
      input: { suggestedId: 'travel' },
      expected: { walletId: 'food', suggested: false },
    },
    {
      case: 'a re-read with a new suggestion keeps the tapped wallet',
      input: { pickedId: 'other', suggestedId: 'travel' },
      expected: { walletId: 'other', suggested: false },
    },
    {
      case: 'tapped wallet archived: falls back to the first suggestion',
      input: { walletIds: ['food', 'other'], pickedId: 'travel' },
      expected: { walletId: 'food', suggested: true },
    },
    {
      case: 'first suggestion archived: the latest suggestion takes over',
      input: { walletIds: ['travel', 'other'], suggestedId: 'other' },
      expected: { walletId: 'other', suggested: true },
    },
    {
      case: 'every known wallet archived selects nothing',
      input: { walletIds: ['travel'], pickedId: 'other', suggestedId: 'other' },
      expected: { walletId: null, suggested: false },
    },
    {
      case: 'first read had no suggestion: a later one is used',
      input: { preselectedId: null, suggestedId: 'food' },
      expected: { walletId: 'food', suggested: true },
    },
    {
      case: 'a suggestion that is not an active wallet is not selected',
      input: { preselectedId: null, suggestedId: 'archived' },
      expected: { walletId: null, suggested: false },
    },
  ])('$case', ({ input, expected }) => {
    expect(selectPayWallet({ ...base, ...input })).toEqual(expected);
  });
});

// SPEC.md section 4 step 3: up to six wallet tiles in sort order; past six, five and "All wallets"
describe('visibleWallets', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `w${i + 1}`);
  it.each<{ case: string; ids: string[]; selectedId: string | null; expected: { shown: string[]; more: number } }>([
    { case: 'no wallets', ids: [], selectedId: null, expected: { shown: [], more: 0 } },
    { case: 'one wallet', ids: ids(1), selectedId: null, expected: { shown: ['w1'], more: 0 } },
    { case: 'exactly six all show', ids: ids(6), selectedId: 'w6', expected: { shown: ids(6), more: 0 } },
    { case: 'seven shows five and two more', ids: ids(7), selectedId: null, expected: { shown: ids(5), more: 2 } },
    { case: 'selecting a shown wallet moves nothing', ids: ids(9), selectedId: 'w2', expected: { shown: ids(5), more: 4 } },
    { case: 'selecting the fifth moves nothing', ids: ids(9), selectedId: 'w5', expected: { shown: ids(5), more: 4 } },
    { case: 'a hidden wallet takes the fifth tile when selected', ids: ids(9), selectedId: 'w8', expected: { shown: ['w1', 'w2', 'w3', 'w4', 'w8'], more: 4 } },
    { case: 'the sixth of seven is hidden, so it takes the fifth tile', ids: ids(7), selectedId: 'w6', expected: { shown: ['w1', 'w2', 'w3', 'w4', 'w6'], more: 2 } },
    { case: 'an unknown selection changes nothing', ids: ids(9), selectedId: 'gone', expected: { shown: ids(5), more: 4 } },
  ])('$case', ({ ids: all, selectedId, expected }) => {
    expect(visibleWallets(all, selectedId)).toEqual(expected);
  });
});

// SPEC.md section 4 step 3: the line under each wallet name
describe('walletLine', () => {
  it.each<{ case: string; quote: WalletQuote; expected: { text: string; isShort: boolean } }>([
    { case: 'left', quote: { kind: 'left', amount: 64000 }, expected: { text: '₹640 left', isShort: false } },
    { case: 'nothing left', quote: { kind: 'left', amount: 0 }, expected: { text: '₹0 left', isShort: false } },
    { case: 'overspent', quote: { kind: 'over', amount: 6000 }, expected: { text: '₹60 over', isShort: true } },
    { case: 'left after this payment', quote: { kind: 'left-after', amount: 44050 }, expected: { text: '₹440.50 left after', isShort: false } },
    { case: 'short', quote: { kind: 'short', amount: 8000 }, expected: { text: '₹80 short', isShort: true } },
    { case: 'no limit', quote: { kind: 'no-limit' }, expected: { text: 'No limit', isShort: false } },
  ])('$case', ({ quote, expected }) => {
    expect(walletLine(quote)).toEqual(expected);
  });
});

// SPEC.md section 6: what the typed amount means, read while the keypad is still being used
describe('readPayAmount', () => {
  it.each<{ case: string; text: string; expected: PayAmount }>([
    { case: 'empty', text: '', expected: { value: null, error: null } },
    { case: 'rupees', text: '200', expected: { value: 20000, error: null } },
    { case: 'a point with no decimals yet is the whole amount', text: '200.', expected: { value: 20000, error: null } },
    { case: 'zero with only a point is not an amount', text: '0.', expected: { value: null, error: null } },
    { case: 'one decimal', text: '200.5', expected: { value: 20050, error: null } },
    { case: 'zero is not an amount', text: '0', expected: { value: null, error: null } },
    { case: 'zero with a point is not an amount', text: '0.0', expected: { value: null, error: null } },
    { case: 'one paisa', text: '0.01', expected: { value: 1, error: null } },
    { case: 'exactly the UPI limit', text: '100000', expected: { value: 10000000, error: null } },
    { case: 'one paisa past the limit', text: '100000.01', expected: { value: 10000001, error: 'Amount above UPI limit' } },
    { case: 'the most the keypad can type is over the limit', text: '999999.99', expected: { value: 99999999, error: 'Amount above UPI limit' } },
  ])('$case', ({ text, expected }) => {
    expect(readPayAmount(text)).toEqual(expected);
  });
});

// SPEC.md section 4 step 3: a tap on the dimmed Pay button names the first thing missing
describe('missingField', () => {
  it.each<{ case: string; amount: PayAmount; walletId: string | null; expected: PayField | null }>([
    { case: 'both there', amount: { value: 20000, error: null }, walletId: 'food', expected: null },
    { case: 'no amount', amount: { value: null, error: null }, walletId: 'food', expected: 'amount' },
    { case: 'no wallet', amount: { value: 20000, error: null }, walletId: null, expected: 'wallet' },
    { case: 'neither: the amount comes first', amount: { value: null, error: null }, walletId: null, expected: 'amount' },
    { case: 'an amount over the limit', amount: { value: 10000001, error: 'Amount above UPI limit' }, walletId: 'food', expected: 'amount' },
  ])('$case', ({ amount, walletId, expected }) => {
    expect(missingField(amount, walletId)).toBe(expected);
  });
});

// SPEC.md section 4 step 4 and section 12: Pay makes one hold, however many taps land
describe('createHoldGate', () => {
  const HELD: StartPaymentResult = { status: 'held', entryId: 'e1' };
  const SHORT: StartPaymentResult = { status: 'not-enough', walletName: 'Food', available: 4000, shortfall: 16000 };
  type Tap = StartPaymentResult | 'fails';

  it.each<{ case: string; taps: Tap[]; expected: { calls: number; results: string[]; locked: boolean } }>([
    { case: 'one tap holds and stays locked', taps: [HELD], expected: { calls: 1, results: ['held'], locked: true } },
    { case: 'a late tap after the hold landed makes no second hold', taps: [HELD, HELD], expected: { calls: 1, results: ['held', 'ignored'], locked: true } },
    { case: 'not enough saved nothing: Pay anyway may hold', taps: [SHORT, HELD], expected: { calls: 2, results: ['not-enough', 'held'], locked: true } },
    { case: 'not enough leaves the screen editable', taps: [SHORT], expected: { calls: 1, results: ['not-enough'], locked: false } },
    { case: 'a failed write may be tried again', taps: ['fails', HELD], expected: { calls: 2, results: ['threw', 'held'], locked: true } },
    { case: 'a failed write leaves the screen editable', taps: ['fails'], expected: { calls: 1, results: ['threw'], locked: false } },
  ])('one tap after another: $case', async ({ taps, expected }) => {
    const gate = createHoldGate();
    let calls = 0;
    const results: string[] = [];
    for (const tap of taps) {
      const hold = async () => {
        calls += 1;
        if (tap === 'fails') throw new Error('disk full');
        return tap;
      };
      results.push(await gate.run(hold).then((r) => r?.status ?? 'ignored', () => 'threw'));
    }
    expect({ calls, results, locked: gate.isLocked() }).toEqual(expected);
  });

  it('a second tap while the first is being written is ignored, and the gate is locked meanwhile', async () => {
    const gate = createHoldGate();
    let calls = 0;
    const hold = async () => {
      calls += 1;
      return HELD;
    };
    const first = gate.run(hold);
    expect(gate.isLocked()).toBe(true);
    expect(await Promise.all([first, gate.run(hold)])).toEqual([HELD, null]);
    expect(calls).toBe(1);
  });
});

// SPEC.md section 4 step 3: "₹440 left after" stays ₹440 after the hold takes the amount off the balance
describe('shownRead', () => {
  const before = { available: 64000 };
  const after: QueryState<{ available: number }> = { status: 'ready', data: { available: 44000 } };
  const failed: QueryState<{ available: number }> = { status: 'error', error: new Error('disk full') };
  it.each<{ case: string; latest: QueryState<{ available: number }>; paidFrom: { available: number } | null; expected: QueryState<{ available: number }> }>([
    { case: 'loading', latest: { status: 'loading' }, paidFrom: null, expected: { status: 'loading' } },
    { case: 'before Pay the latest read shows', latest: after, paidFrom: null, expected: after },
    { case: 'before Pay a failed read shows its error', latest: failed, paidFrom: null, expected: failed },
    { case: 'the re-read after the hold does not take the amount off twice', latest: after, paidFrom: before, expected: { status: 'ready', data: before } },
    { case: 'a failed re-read after the hold does not hide the overlay', latest: failed, paidFrom: before, expected: { status: 'ready', data: before } },
  ])('$case', ({ latest, paidFrom, expected }) => {
    expect(shownRead(latest, paidFrom)).toEqual(expected);
  });
});
