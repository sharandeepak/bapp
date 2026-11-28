import type { EntryKind, EntryStatus, EntryTotal } from '@/types/ledger';

import { balancesByWallet, isOverspend, spendCountsByWallet, walletBalance } from './balance';

const t = (kind: EntryKind, status: EntryStatus, amount: number, periodKey = '2026-12', walletId = 'food', count = 1): EntryTotal => ({
  walletId, kind, status, periodKey, amount, count,
});

// SPEC.md section 2: balance rules.
describe('walletBalance', () => {
  it.each<{ case: string; totals: EntryTotal[]; expected: { available: number; spentInPeriod: number; pending: number } }>([
    { case: 'no entries is zero', totals: [], expected: { available: 0, spentInPeriod: 0, pending: 0 } },
    { case: 'credit adds', totals: [t('credit', 'confirmed', 100000)], expected: { available: 100000, spentInPeriod: 0, pending: 0 } },
    { case: 'confirmed debit subtracts and counts as spent', totals: [t('credit', 'confirmed', 100000), t('debit', 'confirmed', 20000)], expected: { available: 80000, spentInPeriod: 20000, pending: 0 } },
    { case: 'pending debit already reduces available', totals: [t('credit', 'confirmed', 100000), t('debit', 'pending', 20000)], expected: { available: 80000, spentInPeriod: 20000, pending: 20000 } },
    { case: 'cancelled debit does not count', totals: [t('credit', 'confirmed', 100000), t('debit', 'cancelled', 20000)], expected: { available: 100000, spentInPeriod: 0, pending: 0 } },
    { case: 'expire subtracts', totals: [t('credit', 'confirmed', 100000, '2026-11'), t('expire', 'confirmed', 30000, '2026-12')], expected: { available: 70000, spentInPeriod: 0, pending: 0 } },
    { case: 'signed adjust adds or subtracts', totals: [t('adjust', 'confirmed', 5000), t('adjust', 'confirmed', -2000)], expected: { available: 3000, spentInPeriod: 0, pending: 0 } },
    { case: 'last month debit is not spent this month', totals: [t('credit', 'confirmed', 100000, '2026-11'), t('debit', 'confirmed', 40000, '2026-11')], expected: { available: 60000, spentInPeriod: 0, pending: 0 } },
    { case: 'overspend goes negative', totals: [t('credit', 'confirmed', 80000), t('debit', 'confirmed', 86000)], expected: { available: -6000, spentInPeriod: 86000, pending: 0 } },
    { case: 'spent adds pending and confirmed debits', totals: [t('credit', 'confirmed', 100000), t('debit', 'confirmed', 20000), t('debit', 'pending', 16000)], expected: { available: 64000, spentInPeriod: 36000, pending: 16000 } },
    { case: 'last month pending debit reduces available but is not spent this month', totals: [t('credit', 'confirmed', 100000, '2026-11'), t('debit', 'pending', 20000, '2026-11')], expected: { available: 80000, spentInPeriod: 0, pending: 20000 } },
    { case: 'negative balance carries: no credit this month yet', totals: [t('credit', 'confirmed', 80000, '2026-11'), t('debit', 'confirmed', 86000, '2026-11'), t('credit', 'confirmed', 100000)], expected: { available: 94000, spentInPeriod: 0, pending: 0 } },
    { case: 'other wallets are ignored', totals: [t('credit', 'confirmed', 100000, '2026-12', 'fun')], expected: { available: 0, spentInPeriod: 0, pending: 0 } },
  ])('$case', ({ totals, expected }) => {
    expect(walletBalance(totals, 'food', '2026-12')).toEqual(expected);
  });
});

describe('balancesByWallet', () => {
  it('keeps one balance per wallet', () => {
    const result = balancesByWallet(
      [t('credit', 'confirmed', 100000, '2026-12', 'food'), t('credit', 'confirmed', 50000, '2026-12', 'fun'), t('debit', 'pending', 1000, '2026-12', 'fun')],
      '2026-12',
    );
    expect(Object.fromEntries(result)).toEqual({
      food: { available: 100000, spentInPeriod: 0, pending: 0 },
      fun: { available: 49000, spentInPeriod: 1000, pending: 1000 },
    });
  });
});

// design/README.md: the wallet tile's "9 spends" chip counts this period's debits.
describe('spendCountsByWallet', () => {
  it.each<{ case: string; totals: EntryTotal[]; expected: Record<string, number> }>([
    { case: 'no entries is empty', totals: [], expected: {} },
    { case: 'confirmed and pending debits this period count', totals: [t('debit', 'confirmed', 20000, '2026-12', 'food', 3), t('debit', 'pending', 1000, '2026-12', 'food', 1)], expected: { food: 4 } },
    { case: 'cancelled debits do not count', totals: [t('debit', 'cancelled', 20000, '2026-12', 'food', 2)], expected: {} },
    { case: 'last month debits do not count', totals: [t('debit', 'confirmed', 20000, '2026-11', 'food', 5)], expected: {} },
    { case: 'credits, expires and adjusts are not spends', totals: [t('credit', 'confirmed', 100000), t('expire', 'confirmed', 100), t('adjust', 'confirmed', -100)], expected: {} },
    { case: 'one count per wallet', totals: [t('debit', 'confirmed', 100, '2026-12', 'food', 2), t('debit', 'confirmed', 100, '2026-12', 'fun', 1)], expected: { food: 2, fun: 1 } },
  ])('$case', ({ totals, expected }) => {
    expect(Object.fromEntries(spendCountsByWallet(totals, '2026-12'))).toEqual(expected);
  });
});

// SPEC.md A6: a debit larger than what is left is an overspend; a wallet with no monthly amount has no limit.
describe('isOverspend', () => {
  it.each<{ case: string; monthlyAmount: number; available: number; amount: number; expected: boolean }>([
    { case: 'less than what is left', monthlyAmount: 100000, available: 50000, amount: 49999, expected: false },
    { case: 'exactly what is left', monthlyAmount: 100000, available: 50000, amount: 50000, expected: false },
    { case: 'one paisa past what is left', monthlyAmount: 100000, available: 50000, amount: 50001, expected: true },
    { case: 'nothing left', monthlyAmount: 100000, available: 0, amount: 1, expected: true },
    { case: 'already negative', monthlyAmount: 100000, available: -2000, amount: 1, expected: true },
    { case: 'Other with no monthly amount and nothing left', monthlyAmount: 0, available: 0, amount: 16000, expected: false },
    { case: 'Other already negative', monthlyAmount: 0, available: -16000, amount: 16000, expected: false },
  ])('$case', ({ monthlyAmount, available, amount, expected }) => {
    expect(isOverspend({ monthlyAmount }, available, amount)).toBe(expected);
  });
});
