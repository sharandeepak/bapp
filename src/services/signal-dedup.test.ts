import type { Entry, Verification } from '@/types/ledger';
import type { SignalSource } from '@/types/signals';

import {
  attachesToManual,
  joinsSaved,
  pairFor,
  recordCardDecision,
  samePayment,
  shouldOpenCard,
  signalVerification,
  strongerVerification,
  type CardedSignal,
  type AccountSignal,
  type CardSignal,
  type SavedSignal,
} from './signal-dedup';

const T0 = Date.parse('2026-12-20T04:30:00.000Z');
const MIN = 60_000;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const REF_A = '612345678901';
const REF_B = '698765432109';

/** A signal `ms` after T0. ₹120, no reference, no payee UPI ID unless given. */
function sig(id: string, source: SignalSource, ms: number, over: Partial<CardSignal> = {}): CardSignal {
  return { id, source, amount: 12000, upiRef: null, payeeUpiId: null, at: at(ms), ...over };
}

// .scratch/payment-signals/spec.md, duplicate rule: when two signals are the same payment (rules 1 to 3).
describe('samePayment', () => {
  it.each<{ case: string; a: CardSignal; b: CardSignal; expected: boolean }>([
    { case: 'notification then SMS 4 min later, no references', a: sig('n', 'notification', 0), b: sig('s', 'sms', 4 * MIN, { upiRef: REF_A }), expected: true },
    { case: 'references equal, 25 min apart: the reference decides', a: sig('n', 'notification', 0, { upiRef: REF_A }), b: sig('s', 'sms', 25 * MIN, { upiRef: REF_A }), expected: true },
    { case: 'references differ, same amount, 1 min apart', a: sig('n', 'notification', 0, { upiRef: REF_A }), b: sig('s', 'sms', MIN, { upiRef: REF_B }), expected: false },
    { case: 'exactly 10 min apart, window inclusive', a: sig('n', 'notification', 0), b: sig('s', 'sms', 10 * MIN), expected: true },
    { case: '10 min and 1 ms apart', a: sig('n', 'notification', 0), b: sig('s', 'sms', 10 * MIN + 1), expected: false },
    { case: 'the SMS may arrive first', a: sig('s', 'sms', 0, { upiRef: REF_A }), b: sig('n', 'notification', -30_000), expected: true },
    { case: 'different amounts', a: sig('n', 'notification', 0), b: sig('s', 'sms', MIN, { amount: 12100 }), expected: false },
    { case: 'payee UPI IDs differ', a: sig('n', 'notification', 0, { payeeUpiId: 'tea@ybl' }), b: sig('s', 'sms', MIN, { payeeUpiId: 'chai@ybl' }), expected: false },
    { case: 'payee UPI IDs equal, case ignored', a: sig('n', 'notification', 0, { payeeUpiId: 'Tea@YBL' }), b: sig('s', 'sms', MIN, { payeeUpiId: 'tea@ybl' }), expected: true },
    { case: 'only one has a payee UPI ID', a: sig('n', 'notification', 0), b: sig('s', 'sms', MIN, { payeeUpiId: 'tea@ybl' }), expected: true },
    { case: 'same source is never the same payment', a: sig('n1', 'notification', 0), b: sig('n2', 'notification', MIN), expected: false },
  ])('$case', ({ a, b, expected }) => {
    expect(samePayment(a, b)).toBe(expected);
    expect(samePayment(b, a)).toBe(expected);
  });
});

// .scratch/payment-signals/spec.md, the native card: one payment opens the card once. Each signal
// runs through shouldOpenCard and recordCardDecision at its own arrival time, as the receiver and
// the listener do, with every other card rule passing.
describe('shouldOpenCard', () => {
  it.each<{ case: string; signals: CardSignal[]; expected: boolean[] }>([
    { case: 'notification ₹120, no card in the last 10 min', signals: [sig('n', 'notification', 0)], expected: [true] },
    { case: 'notification ₹120, then SMS ₹120 4 min later, notification has no ref', signals: [sig('n', 'notification', 0), sig('s', 'sms', 4 * MIN, { upiRef: REF_A })], expected: [true, false] },
    { case: 'SMS ₹120 with ref, then notification ₹120 30 s later', signals: [sig('s', 'sms', 0, { upiRef: REF_A }), sig('n', 'notification', 30_000)], expected: [true, false] },
    { case: 'both have refs, refs equal, 9 min apart', signals: [sig('n', 'notification', 0, { upiRef: REF_A }), sig('s', 'sms', 9 * MIN, { upiRef: REF_A })], expected: [true, false] },
    { case: 'both have refs, refs differ, same amount, 1 min apart', signals: [sig('n', 'notification', 0, { upiRef: REF_A }), sig('s', 'sms', MIN, { upiRef: REF_B })], expected: [true, true] },
    { case: 'same amount exactly 10 min apart (window inclusive)', signals: [sig('n', 'notification', 0), sig('s', 'sms', 10 * MIN)], expected: [true, false] },
    { case: 'same amount 10 min + 1 ms apart, no ref', signals: [sig('n', 'notification', 0), sig('s', 'sms', 10 * MIN + 1)], expected: [true, true] },
    { case: 'same amount within 10 min, payee UPI IDs differ', signals: [sig('n', 'notification', 0, { payeeUpiId: 'tea@ybl' }), sig('s', 'sms', MIN, { payeeUpiId: 'chai@ybl' })], expected: [true, true] },
    { case: 'different amount within 10 min', signals: [sig('n', 'notification', 0), sig('s', 'sms', MIN, { amount: 4000 })], expected: [true, true] },
    {
      case: 'two ₹20 notifications 1 min apart, then two ₹20 SMS (one-to-one pairing)',
      signals: [sig('n1', 'notification', 0, { amount: 2000 }), sig('n2', 'notification', MIN, { amount: 2000 }), sig('s1', 'sms', 3 * MIN, { amount: 2000 }), sig('s2', 'sms', 4 * MIN, { amount: 2000 })],
      expected: [true, true, false, false],
    },
    {
      case: 'two ₹20 payments, notification for the first only, SMS for both',
      signals: [sig('n1', 'notification', 0, { amount: 2000 }), sig('s1', 'sms', 2 * MIN, { amount: 2000 }), sig('s2', 'sms', 3 * MIN, { amount: 2000 })],
      expected: [true, false, true],
    },
    { case: 'same signal id delivered twice', signals: [sig('n', 'notification', 0), sig('n', 'notification', 5_000)], expected: [true, false] },
    { case: 'same source, same amount, 1 min apart, no ref', signals: [sig('n1', 'notification', 0), sig('n2', 'notification', MIN)], expected: [true, true] },
    { case: 'a third signal after a pair is a new payment', signals: [sig('n', 'notification', 0), sig('s1', 'sms', MIN), sig('s2', 'sms', 2 * MIN)], expected: [true, false, true] },
    // Ticket 16: a payment has up to three signals, one per source (ticket 11).
    { case: 'SMS, then notification, then bank email for one payment: one card', signals: [sig('s', 'sms', 0, { upiRef: REF_A }), sig('n', 'notification', 30_000), sig('e', 'email', 3 * MIN, { upiRef: REF_A })], expected: [true, false, false] },
    { case: 'bank email, then SMS, then notification, all with the reference: one card', signals: [sig('e', 'email', 0, { upiRef: REF_A }), sig('s', 'sms', MIN, { upiRef: REF_A }), sig('n', 'notification', 2 * MIN, { upiRef: REF_A })], expected: [true, false, false] },
    { case: 'SMS and its email, then a second email of the same amount 1 min later: a new payment', signals: [sig('s', 'sms', 0), sig('e1', 'email', MIN), sig('e2', 'email', 2 * MIN)], expected: [true, false, true] },
  ])('$case', ({ signals, expected }) => {
    let recent: CardedSignal[] = [];
    const opened = signals.map((s) => {
      const open = shouldOpenCard(s, recent, s.at);
      recent = recordCardDecision(s, recent, s.at, open);
      return open;
    });
    expect(opened).toEqual(expected);
  });
});

// The list the native side keeps: signals carded in the last 10 minutes, with the sources that joined each.
describe('recordCardDecision', () => {
  const carded = (s: CardSignal, pairedWith: CardSignal['source'][] = []): CardedSignal => ({ ...s, pairedWith });
  it.each<{ case: string; signal: CardSignal; recent: CardedSignal[]; now: number; opened: boolean; expected: CardedSignal[] }>([
    { case: 'an opened card is added with no source joined', signal: sig('n', 'notification', 0), recent: [], now: 0, opened: true, expected: [carded(sig('n', 'notification', 0))] },
    { case: 'no card, no partner: nothing added', signal: sig('n', 'notification', 0), recent: [], now: 0, opened: false, expected: [] },
    {
      case: 'a partner records the source that joined it',
      signal: sig('s', 'sms', MIN),
      recent: [carded(sig('n', 'notification', 0))],
      now: MIN,
      opened: false,
      expected: [carded(sig('n', 'notification', 0), ['sms'])],
    },
    {
      case: 'a third source joins the same partner',
      signal: sig('e', 'email', 2 * MIN),
      recent: [carded(sig('n', 'notification', 0), ['sms'])],
      now: 2 * MIN,
      opened: false,
      expected: [carded(sig('n', 'notification', 0), ['sms', 'email'])],
    },
    {
      case: 'a source that already joined skips that partner: a new payment',
      signal: sig('s2', 'sms', 2 * MIN),
      recent: [carded(sig('n', 'notification', 0), ['sms'])],
      now: 2 * MIN,
      opened: true,
      expected: [carded(sig('n', 'notification', 0), ['sms']), carded(sig('s2', 'sms', 2 * MIN))],
    },
    {
      case: 'entries older than 10 min are dropped, exactly 10 min is kept',
      signal: sig('x', 'sms', 10 * MIN, { amount: 1 }),
      recent: [carded(sig('old', 'notification', -1)), carded(sig('edge', 'notification', 0))],
      now: 10 * MIN,
      opened: false,
      expected: [carded(sig('edge', 'notification', 0))],
    },
    { case: 'a repeat id changes nothing', signal: sig('n', 'notification', MIN), recent: [carded(sig('n', 'notification', 0))], now: MIN, opened: true, expected: [carded(sig('n', 'notification', 0))] },
  ])('$case', ({ signal, recent, now, opened, expected }) => {
    expect(recordCardDecision(signal, recent, at(now), opened)).toEqual(expected);
  });
});

// Rule 4: pairing is one to one, oldest unpaired first, across sources.
describe('pairFor', () => {
  type Candidate = CardSignal & { paired: boolean };
  const c = (s: CardSignal, paired = false): Candidate => ({ ...s, paired });
  it.each<{ case: string; signal: CardSignal; candidates: Candidate[]; expected: string | null }>([
    { case: 'no candidates', signal: sig('s', 'sms', MIN), candidates: [], expected: null },
    { case: 'the oldest unpaired one of the other source', signal: sig('s', 'sms', 3 * MIN), candidates: [c(sig('n2', 'notification', MIN)), c(sig('n1', 'notification', 0))], expected: 'n1' },
    { case: 'a paired one is skipped', signal: sig('s', 'sms', 3 * MIN), candidates: [c(sig('n1', 'notification', 0), true), c(sig('n2', 'notification', MIN))], expected: 'n2' },
    { case: 'same source is skipped', signal: sig('s2', 'sms', 3 * MIN), candidates: [c(sig('s1', 'sms', 0))], expected: null },
    { case: 'not the same payment is skipped', signal: sig('s', 'sms', 3 * MIN, { upiRef: REF_A }), candidates: [c(sig('n', 'notification', 0, { upiRef: REF_B }))], expected: null },
    { case: 'itself is skipped', signal: sig('s', 'sms', 0), candidates: [c(sig('s', 'sms', 0))], expected: null },
    { case: 'equal time: lower id first', signal: sig('s', 'sms', MIN), candidates: [c(sig('nb', 'notification', 0)), c(sig('na', 'notification', 0))], expected: 'na' },
  ])('$case', ({ signal, candidates, expected }) => {
    expect(pairFor(signal, candidates)?.id ?? null).toBe(expected);
  });
});

// .scratch/payment-signals/spec.md: a signal attaches to a quick-add (or added-by-hand) entry with
// an equal amount within 10 minutes after it and no reference conflict.
describe('attachesToManual', () => {
  const manual = (over: Partial<Entry> = {}): Entry => ({
    id: 'q', walletId: 'travel', kind: 'debit', status: 'confirmed', amount: 4000, periodKey: '2026-12', occurredAt: at(0), resolvedAt: at(0),
    source: 'manual', verification: 'manual', merchantUpiId: null, merchantName: null, merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false, ...over,
  });
  it.each<{ case: string; signal: CardSignal; entry: Entry; expected: boolean }>([
    { case: 'quick add ₹40, then notification ₹40 3 min later', signal: sig('n', 'notification', 3 * MIN, { amount: 4000 }), entry: manual(), expected: true },
    { case: 'exactly 10 min after', signal: sig('s', 'sms', 10 * MIN, { amount: 4000 }), entry: manual(), expected: true },
    { case: '10 min and 1 ms after', signal: sig('s', 'sms', 10 * MIN + 1, { amount: 4000 }), entry: manual(), expected: false },
    { case: 'signal before the entry', signal: sig('s', 'sms', -1, { amount: 4000 }), entry: manual(), expected: false },
    { case: 'different amount', signal: sig('n', 'notification', MIN, { amount: 4100 }), entry: manual(), expected: false },
    { case: 'entry already has a signal', signal: sig('s', 'sms', MIN, { amount: 4000 }), entry: manual({ smsId: 'n-1' }), expected: false },
    { case: 'reference conflict', signal: sig('s', 'sms', MIN, { amount: 4000, upiRef: REF_B }), entry: manual({ upiRef: REF_A }), expected: false },
    { case: 'payee UPI IDs differ', signal: sig('s', 'sms', MIN, { amount: 4000, payeeUpiId: 'a@ybl' }), entry: manual({ merchantUpiId: 'b@ybl' }), expected: false },
    { case: 'a bapp payment is not a manual entry', signal: sig('s', 'sms', MIN, { amount: 4000 }), entry: manual({ source: 'qr' }), expected: false },
    { case: 'a cancelled entry', signal: sig('s', 'sms', MIN, { amount: 4000 }), entry: manual({ status: 'cancelled' }), expected: false },
    { case: 'a credit', signal: sig('s', 'sms', MIN, { amount: 4000 }), entry: manual({ kind: 'credit' }), expected: false },
  ])('$case', ({ signal, entry, expected }) => {
    expect(attachesToManual(signal, entry)).toBe(expected);
  });
});

// Verification strength, weakest to strongest: auto, manual, notification, sms. Only ever raised.
describe('strongerVerification', () => {
  it.each<{ case: string; current: Verification | null; signal: Verification; expected: Verification }>([
    { case: 'none becomes the signal', current: null, signal: 'notification', expected: 'notification' },
    { case: 'auto rises to notification', current: 'auto', signal: 'notification', expected: 'notification' },
    { case: 'manual rises to notification', current: 'manual', signal: 'notification', expected: 'notification' },
    { case: 'notification rises to sms', current: 'notification', signal: 'sms', expected: 'sms' },
    { case: 'sms stays sms after a notification', current: 'sms', signal: 'notification', expected: 'sms' },
    { case: 'notification stays after auto', current: 'notification', signal: 'auto', expected: 'notification' },
    // SPEC.md section 2: email and sms are equal (both come from the bank). A later signal only raises.
    { case: 'auto rises to email', current: 'auto', signal: 'email', expected: 'email' },
    { case: 'notification rises to email', current: 'notification', signal: 'email', expected: 'email' },
    { case: 'email stays email after an sms', current: 'email', signal: 'sms', expected: 'email' },
    { case: 'sms stays sms after an email', current: 'sms', signal: 'email', expected: 'sms' },
    { case: 'email stays email after a notification', current: 'email', signal: 'notification', expected: 'email' },
  ])('$case', ({ current, signal, expected }) => {
    expect(strongerVerification(current, signal)).toBe(expected);
  });

  it.each<{ source: SignalSource; expected: Verification }>([
    { source: 'sms', expected: 'sms' },
    { source: 'notification', expected: 'notification' },
    { source: 'email', expected: 'email' },
  ])('a $source signal verifies as $expected', ({ source, expected }) => {
    expect(signalVerification(source)).toBe(expected);
  });
});

// .scratch/payment-signals/spec.md, duplicate rule: a fetched bank email the scan will join to a
// saved payment asks no card (SPEC.md section 5, bank email).
describe('joinsSaved', () => {
  const NO_ACCOUNT = { bankId: null, accountLast4: null };
  const HDFC_4321 = { bankId: 'hdfc', accountLast4: '4321' };
  const saved = (id: string, source: SignalSource, ms: number, over: Partial<SavedSignal> = {}): SavedSignal => ({ ...sig(id, source, ms), ...NO_ACCOUNT, pairedId: null, ...over });
  const fetched = (id: string, ms: number, over: Partial<AccountSignal> = {}): AccountSignal => ({ ...sig(id, 'email', ms), ...NO_ACCOUNT, ...over });
  const email = fetched('e1', 5 * MIN, { upiRef: REF_A });
  it.each<{ case: string; signal: AccountSignal; saved: SavedSignal[]; expected: boolean }>([
    { case: 'nothing saved', signal: email, saved: [], expected: false },
    { case: 'saved already, same id', signal: email, saved: [saved('e1', 'email', 5 * MIN, { upiRef: REF_A })], expected: true },
    { case: 'a saved email with the same reference (the other mailbox)', signal: email, saved: [saved('e9', 'email', 5 * MIN, { upiRef: REF_A })], expected: true },
    { case: 'the SMS with the same reference, 15 minutes before', signal: email, saved: [saved('s1', 'sms', -10 * MIN, { upiRef: REF_A })], expected: true },
    { case: 'an SMS with another reference', signal: email, saved: [saved('s1', 'sms', 4 * MIN, { upiRef: REF_B })], expected: false },
    { case: 'a notification with no reference, 10 minutes before', signal: email, saved: [saved('n1', 'notification', -5 * MIN)], expected: true },
    { case: 'a notification with no reference, 10 minutes and 1 ms before', signal: email, saved: [saved('n1', 'notification', -5 * MIN - 1)], expected: false },
    { case: 'a saved SMS of another amount', signal: email, saved: [saved('s1', 'sms', 4 * MIN, { upiRef: REF_A, amount: 99900 })], expected: false },
    {
      case: 'an SMS whose payment has an email already: a second payment',
      signal: fetched('e2', 5 * MIN),
      saved: [saved('s1', 'sms', 4 * MIN), saved('e0', 'email', 4 * MIN, { upiRef: REF_B, pairedId: 's1' })],
      expected: false,
    },
    {
      case: 'a notification paired with an SMS (linked the other way), no email yet',
      signal: fetched('e2', 5 * MIN),
      saved: [saved('n1', 'notification', 3 * MIN, { pairedId: 's1' }), saved('s1', 'sms', 4 * MIN)],
      expected: true,
    },
    // Tracked accounts: two signals naming different accounts are two payments (the scan's partnerFor).
    { case: 'an SMS naming another account, no references, 1 minute apart', signal: fetched('e2', 5 * MIN, HDFC_4321), saved: [saved('s1', 'sms', 4 * MIN, { bankId: 'hdfc', accountLast4: '1111' })], expected: false },
    { case: 'an SMS naming the same account', signal: fetched('e2', 5 * MIN, HDFC_4321), saved: [saved('s1', 'sms', 4 * MIN, HDFC_4321)], expected: true },
    { case: 'an SMS naming no account', signal: fetched('e2', 5 * MIN, HDFC_4321), saved: [saved('s1', 'sms', 4 * MIN)], expected: true },
    {
      case: 'a notification whose payment has an SMS naming another reference',
      signal: email,
      saved: [saved('n1', 'notification', 4 * MIN), saved('s1', 'sms', 4 * MIN, { upiRef: REF_B, pairedId: 'n1' })],
      expected: false,
    },
    {
      case: 'a notification whose payment has an SMS naming another account',
      signal: fetched('e2', 5 * MIN, HDFC_4321),
      saved: [saved('n1', 'notification', 4 * MIN), saved('s1', 'sms', 4 * MIN, { bankId: 'hdfc', accountLast4: '1111', pairedId: 'n1' })],
      expected: false,
    },
    { case: 'a notification linked to a signal not loaded: its payment takes none', signal: fetched('e2', 5 * MIN), saved: [saved('n1', 'notification', 4 * MIN, { pairedId: 'gone' })], expected: false },
  ])('$case', ({ signal, saved: list, expected }) => {
    expect(joinsSaved(signal, list)).toBe(expected);
  });
});
