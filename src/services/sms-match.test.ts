import type { Entry } from '@/types/ledger';

import { dueForAutoConfirm, fitsPayment, matchSmsToHolds, upgradableBy, type SmsDebit, type SmsOutcome } from './sms-match';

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

// SPEC.md section 5, matching and outcomes; section 12, two pending payments, late SMS, same SMS twice.
describe('matchSmsToHolds', () => {
  it.each<{ case: string; sms: SmsDebit[]; pending: Entry[]; auto: Entry[]; usedRefs: string[]; expected: SmsOutcome[] }>([
    {
      case: 'SMS matches the pending payment',
      sms: [sms('s1', { upiRef: '612345678901' })], pending: [hold('p1')], auto: [], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'confirm', entryId: 'p1' }],
    },
    {
      case: 'debit SMS with no pending payment is unassigned',
      sms: [sms('s1')], pending: [], auto: [], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'unassigned' }],
    },
    {
      case: 'SMS that fits no rule is unassigned',
      sms: [sms('s1', { amount: 30000 })], pending: [hold('p1')], auto: [], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'unassigned' }],
    },
    {
      case: 'two pending payments, same amount, no UPI ID: the oldest wins',
      sms: [sms('s1')],
      pending: [hold('p2', { occurredAt: '2026-12-20T04:30:30.000Z' }), hold('p1')], auto: [], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'confirm', entryId: 'p1' }],
    },
    {
      case: 'same start time: the lower id wins',
      sms: [sms('s1')], pending: [hold('pb'), hold('pa')], auto: [], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'confirm', entryId: 'pa' }],
    },
    {
      case: 'two SMS, two payments: each SMS confirms one payment, oldest first',
      sms: [sms('s2', { receivedAt: '2026-12-20T04:32:00.000Z', upiRef: '612345678902' }), sms('s1', { upiRef: '612345678901' })],
      pending: [hold('p1'), hold('p2', { occurredAt: '2026-12-20T04:30:30.000Z' })], auto: [], usedRefs: [],
      expected: [
        { smsId: 's1', kind: 'confirm', entryId: 'p1' },
        { smsId: 's2', kind: 'confirm', entryId: 'p2' },
      ],
    },
    {
      case: 'two pending payments, one SMS: the second waits',
      sms: [sms('s1')], pending: [hold('p1'), hold('p2')], auto: [], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'confirm', entryId: 'p1' }],
    },
    {
      case: 'UPI ID picks the right payment even when it is not the oldest',
      sms: [sms('s1', { payeeUpiId: 'coffee@okaxis' })],
      pending: [hold('p1'), hold('p2', { occurredAt: '2026-12-20T04:30:30.000Z', merchantUpiId: 'coffee@okaxis' })], auto: [], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'confirm', entryId: 'p2' }],
    },
    {
      case: 'rule 4: UPI reference already used is a duplicate',
      sms: [sms('s1', { upiRef: '612345678901' })], pending: [hold('p1')], auto: [], usedRefs: ['612345678901'],
      expected: [{ smsId: 's1', kind: 'duplicate' }],
    },
    {
      case: 'same reference twice in one read: the second is a duplicate',
      sms: [sms('s1', { upiRef: '612345678901' }), sms('s2', { receivedAt: '2026-12-20T04:31:05.000Z', upiRef: '612345678901' })],
      pending: [hold('p1'), hold('p2')], auto: [], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'confirm', entryId: 'p1' }, { smsId: 's2', kind: 'duplicate' }],
    },
    {
      case: 'same SMS id twice in one read: the second is a duplicate',
      sms: [sms('s1'), sms('s1')], pending: [hold('p1'), hold('p2')], auto: [], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'confirm', entryId: 'p1' }, { smsId: 's1', kind: 'duplicate' }],
    },
    {
      case: 'a cancelled payment is not a hold',
      sms: [sms('s1')], pending: [hold('p1', { status: 'cancelled' })], auto: [], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'unassigned' }],
    },
    {
      case: 'late SMS that fits an auto-confirmed payment upgrades it',
      sms: [sms('s1', { receivedAt: '2026-12-20T04:45:00.000Z', upiRef: '612345678901' })], pending: [], auto: [autoConfirmed('a1')], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'upgrade', entryId: 'a1' }],
    },
    {
      case: 'a pending payment beats an auto-confirmed one',
      sms: [sms('s1')], pending: [hold('p1')], auto: [autoConfirmed('a1', { occurredAt: '2026-12-20T04:29:30.000Z' })], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'confirm', entryId: 'p1' }],
    },
    {
      case: 'late SMS that fits no auto-confirmed payment is unassigned',
      sms: [sms('s1', { payeeUpiId: 'coffee@okaxis' })], pending: [], auto: [autoConfirmed('a1')], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'unassigned' }],
    },
    {
      case: 'an auto-confirmed payment that already has an SMS is not upgraded again',
      sms: [sms('s1')], pending: [], auto: [autoConfirmed('a1', { smsId: 's0', upiRef: '612345678900' })], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'unassigned' }],
    },
    {
      case: 'late SMS that fits a payment you marked as paid upgrades it',
      sms: [sms('s1')], pending: [], auto: [hold('m1', { status: 'confirmed', verification: 'manual' })], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'upgrade', entryId: 'm1' }],
    },
    {
      case: 'a manual entry is never upgraded',
      sms: [sms('s1')], pending: [], auto: [hold('m1', { status: 'confirmed', verification: 'manual', source: 'manual' })], usedRefs: [],
      expected: [{ smsId: 's1', kind: 'unassigned' }],
    },
    {
      case: 'empty read',
      sms: [], pending: [hold('p1')], auto: [], usedRefs: [],
      expected: [],
    },
  ])('$case', ({ sms: list, pending, auto, usedRefs, expected }) => {
    expect(matchSmsToHolds(list, { pending, autoConfirmed: auto }, new Set(usedRefs))).toEqual(expected);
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
  it.each<{ case: string; entry: Entry; verification: 'sms' | 'notification'; upiRef: string | null; expected: boolean }>([
    { case: 'auto-confirmed, by an SMS', entry: autoConfirmed('p'), verification: 'sms', upiRef: REF, expected: true },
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
  ])('$case', ({ entry, verification, upiRef, expected }) => {
    expect(upgradableBy(entry, verification, upiRef)).toBe(expected);
  });
});
