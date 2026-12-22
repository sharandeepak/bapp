import type { Entry, Verification } from '@/types/ledger';

import { dueForAutoConfirm, fitsPayment, upgradableBy, type SmsDebit } from './sms-match';

const T0 = '2026-12-20T04:30:00.000Z'; // payment started

function hold(id: string, over: Partial<Entry> = {}): Entry {
  return {
    id, walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12',
    occurredAt: T0, resolvedAt: null, source: 'qr', verification: null,
    merchantUpiId: 'tea@okaxis', merchantName: 'Sharma Tea', merchantMcc: '5812', upiRef: null, smsId: null, note: null,
    overspend: false, ...over,
  };
}

function sms(id: string, over: Partial<SmsDebit> = {}): SmsDebit {
  return { id, receivedAt: '2026-12-20T04:31:00.000Z', amount: 20000, payeeUpiId: null, payeeName: null, upiRef: null, ...over };
}

const autoConfirmed = (id: string, over: Partial<Entry> = {}) =>
  hold(id, { status: 'confirmed', verification: 'auto', resolvedAt: '2026-12-20T05:00:00.000Z', ...over });

// SPEC.md section 5, matching rules 1 to 3.
describe('fitsPayment', () => {
  it.each<{ case: string; sms: SmsDebit; entry: Entry; expected: boolean }>([
    { case: 'same amount, one minute later, no UPI ID in the SMS', sms: sms('s'), entry: hold('p'), expected: true },
    { case: 'rule 1: one paisa more does not match', sms: sms('s', { amount: 20001 }), entry: hold('p'), expected: false },
    { case: 'rule 1: one paisa less does not match', sms: sms('s', { amount: 19999 }), entry: hold('p'), expected: false },
    { case: 'rule 2: exactly 1 minute before the payment matches', sms: sms('s', { receivedAt: '2026-12-20T04:29:00.000Z' }), entry: hold('p'), expected: true },
    { case: 'rule 2: 1 minute and 1 ms before does not match', sms: sms('s', { receivedAt: '2026-12-20T04:28:59.999Z' }), entry: hold('p'), expected: false },
    { case: 'rule 2: exactly 30 minutes after matches', sms: sms('s', { receivedAt: '2026-12-20T05:00:00.000Z' }), entry: hold('p'), expected: true },
    { case: 'rule 2: 30 minutes and 1 ms after does not match', sms: sms('s', { receivedAt: '2026-12-20T05:00:00.001Z' }), entry: hold('p'), expected: false },
    { case: 'rule 3: same UPI ID matches', sms: sms('s', { payeeUpiId: 'tea@okaxis' }), entry: hold('p'), expected: true },
    { case: 'rule 3: UPI ID compares case-insensitively', sms: sms('s', { payeeUpiId: 'TEA@OKAXIS' }), entry: hold('p'), expected: true },
    { case: 'rule 3: different UPI ID does not match', sms: sms('s', { payeeUpiId: 'coffee@okaxis' }), entry: hold('p'), expected: false },
    { case: 'rule 3: SMS UPI ID but the payment has none does not match', sms: sms('s', { payeeUpiId: 'tea@okaxis' }), entry: hold('p', { merchantUpiId: null }), expected: false },
    { case: 'a credit never matches', sms: sms('s'), entry: hold('p', { kind: 'credit' }), expected: false },
  ])('$case', ({ sms: s, entry, expected }) => {
    expect(fitsPayment(s, entry)).toBe(expected);
  });
});

// SPEC.md section 5, outcomes: no match within 30 minutes.
describe('dueForAutoConfirm', () => {
  it.each<{ case: string; pending: Entry[]; now: string; expected: string[] }>([
    { case: '29 minutes 59 seconds: not yet', pending: [hold('p1')], now: '2026-12-20T04:59:59.999Z', expected: [] },
    { case: 'exactly 30 minutes: due', pending: [hold('p1')], now: '2026-12-20T05:00:00.000Z', expected: ['p1'] },
    { case: 'a day later (app was closed): due', pending: [hold('p1')], now: '2026-12-21T05:00:00.000Z', expected: ['p1'] },
    {
      case: 'only the old ones, oldest first',
      pending: [hold('p3', { occurredAt: '2026-12-20T04:40:00.000Z' }), hold('p2', { occurredAt: '2026-12-20T04:20:00.000Z' }), hold('p1')],
      now: '2026-12-20T05:00:00.000Z',
      expected: ['p2', 'p1'],
    },
    { case: 'a confirmed entry is never due', pending: [hold('p1', { status: 'confirmed' })], now: '2026-12-21T05:00:00.000Z', expected: [] },
    { case: 'a pending non-debit is never due', pending: [hold('p1', { kind: 'adjust' })], now: '2026-12-21T05:00:00.000Z', expected: [] },
    { case: 'nothing pending', pending: [], now: '2026-12-21T05:00:00.000Z', expected: [] },
  ])('$case', ({ pending, now, expected }) => {
    expect(dueForAutoConfirm(pending, now).map((e) => e.id)).toEqual(expected);
  });
});

// .scratch/payment-signals/spec.md: a later signal raises the verification of a confirmed bapp
// payment (SPEC.md section 12, late SMS), and a notification counts as one.
describe('upgradableBy', () => {
  const REF = '612345678901';
  it.each<{ case: string; entry: Entry; verification: Verification; upiRef: string | null; expected: boolean }>([
    { case: 'auto-confirmed, by an SMS', entry: autoConfirmed('p'), verification: 'sms', upiRef: REF, expected: true },
    // SPEC.md section 15: its noon time is made up, so amount and time prove nothing. Catch-up replaces it by name.
    { case: 'an expected subscription charge', entry: autoConfirmed('p', { source: 'subscription' }), verification: 'sms', upiRef: REF, expected: false },
    { case: 'auto-confirmed, by a notification', entry: autoConfirmed('p'), verification: 'notification', upiRef: null, expected: true },
    { case: 'marked paid QR payment, by a notification', entry: hold('p', { status: 'confirmed', verification: 'manual' }), verification: 'notification', upiRef: null, expected: true },
    { case: 'confirmed by a notification, by an SMS', entry: hold('p', { status: 'confirmed', verification: 'notification', smsId: 'n-1' }), verification: 'sms', upiRef: REF, expected: true },
    { case: 'confirmed by a notification, by another notification', entry: hold('p', { status: 'confirmed', verification: 'notification', smsId: 'n-1' }), verification: 'notification', upiRef: null, expected: false },
    { case: 'confirmed by an SMS: nothing is stronger', entry: hold('p', { status: 'confirmed', verification: 'sms', upiRef: REF, smsId: 's1' }), verification: 'sms', upiRef: null, expected: false },
    { case: 'a reference on the entry that differs', entry: hold('p', { status: 'confirmed', verification: 'notification', upiRef: '699999999999' }), verification: 'sms', upiRef: REF, expected: false },
    { case: 'a reference on the entry that is equal', entry: hold('p', { status: 'confirmed', verification: 'notification', upiRef: REF }), verification: 'sms', upiRef: REF, expected: true },
    { case: 'a reference on the entry, none on the signal', entry: hold('p', { status: 'confirmed', verification: 'notification', upiRef: REF }), verification: 'sms', upiRef: null, expected: false },
    { case: 'an expense added by hand is not a bapp payment', entry: hold('p', { status: 'confirmed', verification: 'manual', source: 'manual' }), verification: 'sms', upiRef: null, expected: false },
    { case: 'a pending payment is confirmed, not upgraded', entry: hold('p'), verification: 'sms', upiRef: null, expected: false },
    // SPEC.md section 12: a bank email 2 hours after an auto-confirmed payment raises it to email.
    { case: 'auto-confirmed, by a bank email', entry: autoConfirmed('p'), verification: 'email', upiRef: REF, expected: true },
    { case: 'confirmed by a notification, by a bank email', entry: hold('p', { status: 'confirmed', verification: 'notification', smsId: 'n-1' }), verification: 'email', upiRef: REF, expected: true },
    { case: 'confirmed by an SMS, by a bank email: equal, not raised', entry: hold('p', { status: 'confirmed', verification: 'sms', upiRef: REF, smsId: 's1' }), verification: 'email', upiRef: REF, expected: false },
    { case: 'confirmed by a bank email, by an SMS: equal, not raised', entry: hold('p', { status: 'confirmed', verification: 'email', upiRef: REF, smsId: 'e-mb1-m1' }), verification: 'sms', upiRef: REF, expected: false },
  ])('$case', ({ entry, verification, upiRef, expected }) => {
    expect(upgradableBy(entry, verification, upiRef)).toBe(expected);
  });
});
