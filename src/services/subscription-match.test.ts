import { entry } from '@/repositories/entries/contract';
import type { Entry } from '@/types/ledger';

import { chargeDebit, chargeWindow } from './subscription-match';

const RUPEE = 100;
const ist = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`).toISOString();
const debit = (id: string, over: Partial<Entry> = {}) =>
  entry(id, { amount: 149 * RUPEE, occurredAt: ist('2026-12-16', '10:00'), merchantName: 'NETFLIX ENTERTAINMENT', merchantUpiId: null, source: 'sms', verification: 'sms', ...over });

// SPEC.md section 15, one charge makes one entry. Netflix, ₹149, 16 Dec.
describe('chargeDebit', () => {
  it.each<{ case: string; debits: Entry[]; name?: string; expected: string | null }>([
    { case: 'same name, price and day', debits: [debit('a')], expected: 'a' },
    { case: 'the name in the UPI ID', debits: [debit('a', { merchantName: null, merchantUpiId: 'netflix@icici' })], expected: 'a' },
    { case: '3 days before, first minute', debits: [debit('a', { occurredAt: ist('2026-12-13', '00:00') })], expected: 'a' },
    { case: '4 days before', debits: [debit('a', { occurredAt: ist('2026-12-12', '23:59') })], expected: null },
    { case: '3 days after, last minute', debits: [debit('a', { occurredAt: ist('2026-12-19', '23:59') })], expected: 'a' },
    { case: '4 days after', debits: [debit('a', { occurredAt: ist('2026-12-20', '00:00') })], expected: null },
    { case: '10% more', debits: [debit('a', { amount: 16390 })], expected: 'a' },
    { case: 'over 10% more', debits: [debit('a', { amount: 16391 })], expected: null },
    { case: 'another shop at the same price', debits: [debit('a', { merchantName: 'Sharma Tea Stall' })], expected: null },
    { case: 'no payee', debits: [debit('a', { merchantName: null })], expected: null },
    { case: 'two that fit: the one on the charge day', debits: [debit('a', { occurredAt: ist('2026-12-14', '10:00') }), debit('b')], expected: 'b' },
    { case: 'two that fit: the exact price before the nearer day', debits: [debit('a', { amount: 150 * RUPEE }), debit('b', { occurredAt: ist('2026-12-14', '10:00') })], expected: 'b' },
    { case: 'two that fit: the full name before the first word', name: 'Netflix Premium', debits: [debit('a'), debit('b', { merchantName: 'NETFLIX PREMIUM', amount: 150 * RUPEE })], expected: 'b' },
    { case: 'two the same: the first', debits: [debit('b'), debit('a')], expected: 'a' },
    { case: 'the UPI handle is a bank, not the payee', name: 'Airtel', debits: [debit('a', { merchantName: 'Sharma Tea Stall', merchantUpiId: 'sharma@airtel' })], expected: null },
    { case: 'an expense added by hand, named in its note', debits: [debit('a', { source: 'manual', verification: 'manual', merchantName: null, note: 'Netflix plan' })], expected: 'a' },
    { case: 'a note on another payment names nobody', debits: [debit('a', { merchantName: 'Sharma Tea Stall', note: 'after netflix' })], expected: null },
    { case: 'one linked already, one free', debits: [debit('a', { subscription: { id: 'other', chargeOn: '2026-12-16' } }), debit('b')], expected: 'b' },
    { case: 'cancelled', debits: [debit('a', { status: 'cancelled' })], expected: null },
    { case: 'an expected charge is not a debit', debits: [debit('a', { source: 'subscription' })], expected: null },
    { case: 'first word at the exact price', name: 'Netflix Premium', debits: [debit('a')], expected: 'a' },
    { case: 'first word at another price', name: 'Netflix Premium', debits: [debit('a', { amount: 14901 })], expected: null },
    { case: 'a short first word', name: 'Sony LIV', debits: [debit('a', { merchantName: 'SONY CENTRE' })], expected: null },
    { case: 'none', debits: [], expected: null },
  ])('$case', ({ debits, name = 'Netflix', expected }) => {
    expect(chargeDebit({ name, price: 149 * RUPEE }, '2026-12-16', debits)?.id ?? null).toBe(expected);
  });

  it('the window is whole local days', () => {
    expect(chargeWindow('2026-12-16')).toEqual({ from: ist('2026-12-13', '00:00'), to: '2026-12-19T18:29:59.999Z' });
  });
});
