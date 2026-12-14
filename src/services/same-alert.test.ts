import { NO_ORIGIN, type PaymentSignal } from '@/types/payments';
import type { ReadSignal } from '@/types/signals';

import { sameAlert } from './same-alert';
import { freshSignals, unseenSignals } from './scan-planner';

const T0 = Date.parse('2026-12-20T04:30:00.000Z');
const SEC = 1000;
const MIN = 60 * SEC;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const R1 = '600000000001';
const R2 = '600000000002';

/**
 * A ₹200 DBS debit alert from account 4321, `ms` after T0, read from `mailbox`, with no reference
 * unless `ref` is given. The id says which mailbox: `e-<mailbox>-<message>`.
 */
function email(mailbox: string, message: string, ms: number, over: Partial<ReadSignal> = {}): ReadSignal {
  return {
    id: `e-${mailbox}-${message}`, source: 'email', app: null, sender: 'DBS Bank', receivedAt: at(ms), amount: 20000, payeeUpiId: null, payeeName: 'Tea',
    upiRef: null, bankId: 'dbs', accountLast4: '4321', mailboxId: mailbox, messageId: message, ...over,
  };
}

const other = (id: string, source: 'sms' | 'notification', ms: number, over: Partial<ReadSignal> = {}): ReadSignal => ({
  id, source, app: source === 'notification' ? 'gpay' : null, sender: source === 'sms' ? 'AX-HDFCBK' : 'GPay', receivedAt: at(ms), amount: 20000, payeeUpiId: null, payeeName: 'Tea',
  upiRef: null, ...NO_ORIGIN, ...over,
});

const saved = (signal: ReadSignal, over: Partial<PaymentSignal> = {}): PaymentSignal => ({ ...signal, status: 'unassigned', entryId: null, pairedId: null, ...over });

// .scratch/bank-email/spec.md, signal identity: two bank emails are one signal when they have the
// same bank and UPI reference, or, without a reference, the same account, amount and a signal time
// within 2 minutes. It runs before the D14 pairing, so the same alert in both mailboxes is one
// signal. Story 46: two real payments stay two, so two emails in one mailbox that both lack a
// reference are two payments; only DBS's second email (one with a reference, one without) is one.
describe('freshSignals: the same alert in both mailboxes is one signal', () => {
  it.each<{ case: string; read: ReadSignal[]; saved?: PaymentSignal[]; expected: string[] }>([
    // Same bank and reference.
    { case: 'both mailboxes, same reference, 5 minutes apart: one', read: [email('mb1', 'a', 0, { upiRef: R1 }), email('mb2', 'b', 5 * MIN, { upiRef: R1 })], expected: ['e-mb1-a'] },
    { case: 'both mailboxes, same reference, a fetch 3 hours later: one', read: [email('mb1', 'a', 0, { upiRef: R1 }), email('mb2', 'b', 180 * MIN, { upiRef: R1 })], expected: ['e-mb1-a'] },
    { case: 'both mailboxes, different references: two', read: [email('mb1', 'a', 0, { upiRef: R1 }), email('mb2', 'b', 0, { upiRef: R2 })], expected: ['e-mb1-a', 'e-mb2-b'] },
    { case: 'different banks: two', read: [email('mb1', 'a', 0), email('mb2', 'b', 0, { bankId: 'hdfc' })], expected: ['e-mb1-a', 'e-mb2-b'] },
    // Without a reference: same account, amount and signal time within 2 minutes.
    { case: 'both mailboxes, no reference, 90 seconds apart: one', read: [email('mb1', 'a', 0), email('mb2', 'b', 90 * SEC)], expected: ['e-mb1-a'] },
    { case: 'both mailboxes, no reference, exactly 2 minutes apart: one', read: [email('mb1', 'a', 0), email('mb2', 'b', 2 * MIN)], expected: ['e-mb1-a'] },
    { case: 'both mailboxes, no reference, 2 minutes and 1 second apart: two', read: [email('mb1', 'a', 0), email('mb2', 'b', 2 * MIN + SEC)], expected: ['e-mb1-a', 'e-mb2-b'] },
    { case: 'both mailboxes, no reference, different amounts: two', read: [email('mb1', 'a', 0), email('mb2', 'b', 0, { amount: 2000 })], expected: ['e-mb1-a', 'e-mb2-b'] },
    { case: 'both mailboxes, no reference, different accounts: two', read: [email('mb1', 'a', 0), email('mb2', 'b', 0, { accountLast4: '5678' })], expected: ['e-mb1-a', 'e-mb2-b'] },
    { case: 'both mailboxes, one names the account and one does not: two', read: [email('mb1', 'a', 0), email('mb2', 'b', 0, { accountLast4: null })], expected: ['e-mb1-a', 'e-mb2-b'] },
    { case: 'both mailboxes, neither names an account: one', read: [email('mb1', 'a', 0, { accountLast4: null }), email('mb2', 'b', 30 * SEC, { accountLast4: null })], expected: ['e-mb1-a'] },
    { case: 'one has a reference, the other copy does not: one', read: [email('mb1', 'a', 0, { upiRef: R1 }), email('mb2', 'b', 30 * SEC)], expected: ['e-mb1-a'] },
    // DBS sends a second email per transfer without the reference.
    { case: 'DBS: one mailbox, the second email without the reference: one, with the reference', read: [email('mb1', 'a', 0, { upiRef: R1 }), email('mb1', 'b', 30 * SEC)], expected: ['e-mb1-a'] },
    { case: 'DBS: the email without the reference prints an earlier time: the one with the reference is kept', read: [email('mb1', 'b', 0), email('mb1', 'a', 30 * SEC, { upiRef: R1 })], expected: ['e-mb1-a'] },
    { case: 'DBS: both emails in both mailboxes: one', read: [email('mb1', 'a', 0, { upiRef: R1 }), email('mb1', 'b', 30 * SEC), email('mb2', 'c', 0, { upiRef: R1 }), email('mb2', 'd', 30 * SEC)], expected: ['e-mb1-a'] },
    // Story 46: two real payments a minute apart.
    { case: 'one mailbox, two emails without a reference a minute apart: two payments', read: [email('mb1', 'a', 0), email('mb1', 'b', MIN)], expected: ['e-mb1-a', 'e-mb1-b'] },
    { case: 'both mailboxes, two payments a minute apart, no references: two', read: [email('mb1', 'a', 0), email('mb2', 'c', 0), email('mb1', 'b', MIN), email('mb2', 'd', MIN)], expected: ['e-mb1-a', 'e-mb1-b'] },
    { case: 'both mailboxes, two payments a minute apart with references: two', read: [email('mb1', 'a', 0, { upiRef: R1 }), email('mb2', 'c', 0, { upiRef: R1 }), email('mb1', 'b', MIN, { upiRef: R2 }), email('mb2', 'd', MIN, { upiRef: R2 })], expected: ['e-mb1-a', 'e-mb1-b'] },
    // Against signals an earlier scan saved.
    { case: 'saved from the first mailbox, the copy read from the second: none', read: [email('mb2', 'b', 30 * SEC)], saved: [saved(email('mb1', 'a', 0))], expected: [] },
    { case: 'the saved copy is held: still none', read: [email('mb2', 'b', 30 * SEC)], saved: [saved(email('mb1', 'a', 0), { status: 'held' })], expected: [] },
    { case: 'the saved copy is matched to a payment: still none', read: [email('mb2', 'b', 30 * SEC)], saved: [saved(email('mb1', 'a', 0), { status: 'matched', entryId: 'pay' })], expected: [] },
    { case: 'DBS: the saved email has the reference, the second email is read later: none', read: [email('mb1', 'b', 30 * SEC)], saved: [saved(email('mb1', 'a', 0, { upiRef: R1 }))], expected: [] },
    { case: 'saved from one mailbox, a second payment from the same mailbox: fresh', read: [email('mb1', 'b', MIN)], saved: [saved(email('mb1', 'a', 0))], expected: ['e-mb1-b'] },
    // Saved signals are payments already counted: each is its own alert, never merged with another saved one.
    { case: 'saved from both mailboxes as two payments, the dropped copy of the first read again: none', read: [email('mb2', 'b', 0)], saved: [saved(email('mb1', 'a', 0)), saved(email('mb2', 'd', 90 * SEC))], expected: [] },
    { case: 'saved from both mailboxes as two payments, the first mailbox\'s late copy of the second: none', read: [email('mb1', 'c', 90 * SEC)], saved: [saved(email('mb1', 'a', 0)), saved(email('mb2', 'd', 90 * SEC))], expected: [] },
    { case: 'saved signal 3 minutes away: fresh', read: [email('mb2', 'b', 3 * MIN)], saved: [saved(email('mb1', 'a', 0))], expected: ['e-mb2-b'] },
    // Only bank emails: other sources pair through the duplicate rule instead.
    { case: 'an SMS and a bank email for one payment: both fresh, for pairing', read: [other('s1', 'sms', 0), email('mb1', 'a', 30 * SEC)], expected: ['s1', 'e-mb1-a'] },
    { case: 'an SMS with the email\'s reference: both fresh, for pairing', read: [other('s1', 'sms', 0, { upiRef: R1 }), email('mb1', 'a', 30 * SEC, { upiRef: R1 })], expected: ['s1', 'e-mb1-a'] },
    { case: 'two notifications with no reference a minute apart: both fresh', read: [other('n-1', 'notification', 0), other('n-2', 'notification', MIN)], expected: ['n-1', 'n-2'] },
    // Repeats, as before.
    { case: 'empty read: nothing', read: [], expected: [] },
    { case: 'the same email read twice: one', read: [email('mb1', 'a', 0), email('mb1', 'a', 0)], expected: ['e-mb1-a'] },
  ])('$case', ({ read, saved: before = [], expected }) => {
    expect(freshSignals(read, before).map((s) => s.id)).toEqual(expected);
  });
});

// .scratch/bank-email/spec.md, signal identity: the pair rule `freshSignals` groups by.
describe('sameAlert: two bank emails, one alert', () => {
  it.each<{ case: string; a: ReadSignal; b: ReadSignal; expected: boolean }>([
    { case: 'same bank and reference, hours apart', a: email('mb1', 'a', 0, { upiRef: R1 }), b: email('mb2', 'b', 180 * MIN, { upiRef: R1 }), expected: true },
    { case: 'different references, same time', a: email('mb1', 'a', 0, { upiRef: R1 }), b: email('mb2', 'b', 0, { upiRef: R2 }), expected: false },
    { case: 'same reference, different banks', a: email('mb1', 'a', 0, { upiRef: R1 }), b: email('mb2', 'b', 0, { upiRef: R1, bankId: 'hdfc' }), expected: false },
    { case: 'no references, both mailboxes, exactly 2 minutes apart', a: email('mb1', 'a', 0), b: email('mb2', 'b', 2 * MIN), expected: true },
    { case: 'no references, both mailboxes, 2 minutes and 1 second apart', a: email('mb1', 'a', 0), b: email('mb2', 'b', 2 * MIN + SEC), expected: false },
    { case: 'no references, one mailbox: two payments', a: email('mb1', 'a', 0), b: email('mb1', 'b', 30 * SEC), expected: false },
    { case: 'one reference, one without, one mailbox (DBS)', a: email('mb1', 'a', 0, { upiRef: R1 }), b: email('mb1', 'b', 30 * SEC), expected: true },
    { case: 'no references, different amounts', a: email('mb1', 'a', 0), b: email('mb2', 'b', 0, { amount: 20001 }), expected: false },
    { case: 'no references, different accounts', a: email('mb1', 'a', 0), b: email('mb2', 'b', 0, { accountLast4: '5678' }), expected: false },
    { case: 'no bank', a: email('mb1', 'a', 0, { bankId: null }), b: email('mb2', 'b', 0, { bankId: null }), expected: false },
    { case: 'the same signal', a: email('mb1', 'a', 0), b: email('mb1', 'a', 0), expected: false },
    { case: 'a bank SMS and a bank email: the duplicate rule pairs them instead', a: other('s1', 'sms', 0, { bankId: 'dbs', accountLast4: '4321' }), b: email('mb1', 'a', 0), expected: false },
  ])('$case', ({ a, b, expected }) => {
    expect([sameAlert(a, b), sameAlert(b, a)]).toEqual([expected, expected]);
  });
});

// SPEC.md section 5, scan: the read signals not saved before, which size the scan's windows.
// No same-alert rule here: every copy of an alert counts, so the windows cover whichever is kept.
describe('unseenSignals: read signals not saved before', () => {
  it.each<{ case: string; read: ReadSignal[]; seen?: PaymentSignal[]; expected: string[] }>([
    { case: 'empty read: nothing', read: [], expected: [] },
    { case: 'oldest first', read: [email('mb1', 'b', MIN), email('mb1', 'a', 0)], expected: ['e-mb1-a', 'e-mb1-b'] },
    { case: 'saved by id: skipped', read: [email('mb1', 'a', 0)], seen: [saved(email('mb1', 'a', 0))], expected: [] },
    { case: 'same source and reference as a saved one: skipped', read: [email('mb2', 'b', 0, { upiRef: R1 })], seen: [saved(email('mb1', 'a', 0, { upiRef: R1 }))], expected: [] },
    { case: 'same reference from another source: kept, for pairing', read: [other('s1', 'sms', 0, { upiRef: R1 })], seen: [saved(email('mb1', 'a', 0, { upiRef: R1 }))], expected: ['s1'] },
    { case: 'read twice: once', read: [email('mb1', 'a', 0), email('mb1', 'a', 0)], expected: ['e-mb1-a'] },
    { case: 'the same alert without a reference in both mailboxes: both kept', read: [email('mb1', 'a', 0), email('mb2', 'b', 30 * SEC)], expected: ['e-mb1-a', 'e-mb2-b'] },
  ])('$case', ({ read, seen = [], expected }) => {
    expect(unseenSignals(read, seen).map((s) => s.id)).toEqual(expected);
  });
});
