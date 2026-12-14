import type { TrackedAccount } from '@/types/accounts';
import type { Entry, Wallet } from '@/types/ledger';
import { NO_ORIGIN, type PaymentSignal, type CardChoice } from '@/types/payments';
import type { ReadSignal } from '@/types/signals';

import { planScan, scanWindows, type ScanInput, type ScanSummary, type ScanWrite, type WriteOutcome } from './scan-planner';

const T0 = Date.parse('2026-12-20T04:30:00.000Z');
const MIN = 60_000;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const NOW = at(10 * MIN);
const R1 = '600000000001';
const R2 = '600000000002';

const wallet = (id: string, over: Partial<Wallet> = {}): Wallet => ({
  id, name: id, icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 100000, unusedMoney: 'expire',
  period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null, ...over,
});
const WALLETS = [
  wallet('food', { categoryTag: 'food', sortOrder: 0 }),
  wallet('travel', { categoryTag: 'travel', sortOrder: 1 }),
  wallet('other', { isSystem: true, monthlyAmount: 0, sortOrder: 9 }),
];

/** A signal `ms` after T0: ₹200 to "Tea" with no UPI ID or reference. Ids starting `n-` are notifications. */
function signal(id: string, ms: number, over: Partial<ReadSignal> = {}): ReadSignal {
  const notification = id.startsWith('n-');
  return {
    id, source: notification ? 'notification' : 'sms', app: notification ? 'gpay' : null, sender: notification ? 'GPay' : 'AX-HDFCBK',
    receivedAt: at(ms), amount: 20000, payeeUpiId: null, payeeName: 'Tea', upiRef: null, ...NO_ORIGIN, ...over,
  };
}

/** A signal saved by an earlier scan. */
const saved = (id: string, ms: number, over: Partial<PaymentSignal> = {}): PaymentSignal => ({ ...signal(id, ms), status: 'unassigned', entryId: null, pairedId: null, ...over });

/** A pending bapp payment of ₹200 to tea@okaxis, started at T0. */
const debit = (id: string, over: Partial<Entry> = {}): Entry => ({
  id, walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12', occurredAt: at(0), resolvedAt: null,
  source: 'qr', verification: null, merchantUpiId: 'tea@okaxis', merchantName: 'Tea', merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false, ...over,
});
const confirmed = (id: string, over: Partial<Entry> = {}) => debit(id, { status: 'confirmed', resolvedAt: at(0), ...over });
/** An expense added by hand (quick add): ₹40, no payee. */
const manual = (id: string, over: Partial<Entry> = {}) =>
  confirmed(id, { amount: 4000, source: 'manual', verification: 'manual', merchantUpiId: null, merchantName: null, walletId: 'travel', ...over });

const choice = (id: string, ms: number, walletId: string | null, over: Partial<CardChoice> = {}): CardChoice => ({
  id, amount: 20000, upiRef: null, payeeUpiId: null, receivedAt: at(ms), walletId, by: 'user', decidedAt: at(ms + 5_000), ...over,
});

const input = (over: Partial<ScanInput>): ScanInput => ({
  now: NOW, signals: [], saved: [], entries: [], pending: [], confirmed: [], choices: [], waiting: [], wallets: WALLETS, memory: [], names: [], accounts: [], picked: false, ...over,
});

/** One line per write, so a row reads like the scan's log. */
function label(w: ScanWrite): string {
  switch (w.kind) {
    case 'save':
      return `save ${w.signal.id} ${w.signal.status}`;
    case 'match':
      return `match ${w.signal.id} -> ${w.signal.entryId} ${w.patch.status ? `${w.patch.status} ` : ''}${w.patch.verification}`;
    case 'pair':
      return `pair ${w.signal.id} ~ ${w.signal.pairedId}${w.entry ? ` -> ${w.entry.id} ${w.entry.patch.verification}` : ''}${w.signal.status === 'matched' ? '' : ` ${w.signal.status}`}${w.partnerPatch.status ? ` (partner ${w.partnerPatch.status})` : ''}`;
    case 'assign':
      return `assign ${w.signal.id} -> ${w.wallet.id}${w.learn ? ' learn' : ''}`;
    case 'ignore':
      return `ignore ${w.signalId}`;
    case 'auto-confirm':
      return `auto-confirm ${w.entryId}`;
    case 'drop-choices':
      return `drop ${w.ids.join(',')}`;
    case 'note-account':
      return `note ${w.account.bankId}:${w.account.last4}`;
  }
}

/** The entry an `assign` writes, as the scan service builds it: `e-<signal id>`. */
const assignedEntry = (w: Extract<ScanWrite, { kind: 'assign' }>): Entry =>
  debit(`e-${w.signal.id}`, {
    walletId: w.wallet.id, status: 'confirmed', amount: w.signal.amount, occurredAt: w.signal.receivedAt, resolvedAt: NOW, source: w.signal.source,
    verification: w.signal.source === 'sms' ? 'sms' : 'notification', merchantUpiId: w.signal.payeeUpiId, merchantName: w.signal.payeeName, upiRef: w.signal.upiRef, smsId: w.signal.id,
  });

/**
 * Drives the planner as the scan service would. Every write succeeds unless `outcomes` names its
 * label: that outcome answers the first write with that label.
 */
function run(scan: ScanInput, outcomes: Record<string, WriteOutcome> = {}): { writes: string[]; summary: ScanSummary } {
  const left = new Map(Object.entries(outcomes));
  const writes: string[] = [];
  const plan = planScan(scan);
  let step = plan.next();
  while (!step.done) {
    const write = step.value;
    const name = label(write);
    writes.push(name);
    const forced = left.get(name);
    left.delete(name);
    const outcome: WriteOutcome = forced ?? (write.kind === 'assign' ? { kind: 'assigned', entry: assignedEntry(write), learned: write.learn } : { kind: 'saved' });
    step = plan.next(outcome);
  }
  return { writes, summary: step.value };
}

const ids = (list: { id: string }[]) => list.map((x) => x.id);

// SPEC.md section 5, matching a pending payment: rules 1 to 4, oldest first, one signal per
// payment; section 12: two pending, a payment cancelled or marked paid while the scan reads.
describe('planScan: matching a pending payment', () => {
  it.each<{ case: string; scan: Partial<ScanInput>; outcomes?: Record<string, WriteOutcome>; writes: string[]; confirmed?: string[]; upgraded?: string[]; duplicates?: number }>([
    {
      case: 'rules 1 to 3 hold: confirmed with verification sms',
      scan: { pending: [debit('pay')], signals: [signal('s1', MIN, { payeeUpiId: 'tea@okaxis', upiRef: R1 })] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'],
    },
    {
      case: 'a notification confirms with verification notification',
      scan: { pending: [debit('pay')], signals: [signal('n-1', MIN)] },
      writes: ['match n-1 -> pay confirmed notification'], confirmed: ['pay'],
    },
    {
      case: 'rule 1: amount one paisa off goes to To review',
      scan: { pending: [debit('pay')], signals: [signal('s1', MIN, { amount: 19999 })] },
      writes: ['save s1 unassigned'], confirmed: [],
    },
    {
      case: 'rule 2: exactly 1 minute before the payment started matches',
      scan: { pending: [debit('pay')], signals: [signal('s1', -MIN)] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'],
    },
    {
      case: 'rule 2: 1 minute and 1 ms before does not',
      scan: { pending: [debit('pay')], signals: [signal('s1', -MIN - 1)] },
      writes: ['save s1 unassigned'], confirmed: [],
    },
    {
      case: 'rule 2: exactly 30 minutes after matches',
      scan: { now: at(31 * MIN), pending: [debit('pay')], signals: [signal('s1', 30 * MIN)] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'],
    },
    {
      case: 'rule 2: 30 minutes and 1 ms after does not, and the payment is auto-confirmed',
      scan: { now: at(31 * MIN), pending: [debit('pay')], signals: [signal('s1', 30 * MIN + 1)] },
      writes: ['save s1 unassigned', 'auto-confirm pay'], confirmed: [],
    },
    {
      case: 'rule 3: payee UPI ID equal with case ignored matches',
      scan: { pending: [debit('pay')], signals: [signal('s1', MIN, { payeeUpiId: 'TEA@OKAXIS' })] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'],
    },
    {
      case: 'rule 3: another payee UPI ID does not',
      scan: { pending: [debit('pay')], signals: [signal('s1', MIN, { payeeUpiId: 'chai@okaxis' })] },
      writes: ['save s1 unassigned'], confirmed: [],
    },
    {
      case: 'rule 4: a reference already on another entry is a duplicate, and nothing else is written',
      scan: { pending: [debit('pay')], signals: [signal('s1', MIN, { upiRef: R1 })] },
      outcomes: { 'match s1 -> pay confirmed sms': { kind: 'seen' } },
      writes: ['match s1 -> pay confirmed sms'], confirmed: [], duplicates: 1,
    },
    {
      case: 'two pending, same amount, signal with no UPI ID: the oldest wins, the second waits',
      scan: { pending: [debit('late', { occurredAt: at(MIN) }), debit('early')], signals: [signal('s1', 2 * MIN)] },
      writes: ['match s1 -> early confirmed sms'], confirmed: ['early'],
    },
    {
      case: 'two pending and two signals: each signal confirms one payment',
      scan: { pending: [debit('a'), debit('b', { occurredAt: at(MIN) })], signals: [signal('s2', 3 * MIN, { upiRef: R2 }), signal('s1', 2 * MIN, { upiRef: R1 })] },
      writes: ['match s1 -> a confirmed sms', 'match s2 -> b confirmed sms'], confirmed: ['a', 'b'],
    },
    {
      case: 'two pending with the same start time: the lower id wins',
      scan: { pending: [debit('b'), debit('a')], signals: [signal('s1', MIN)] },
      writes: ['match s1 -> a confirmed sms'], confirmed: ['a'],
    },
    {
      case: 'the payee UPI ID picks the right payment even when it is not the oldest',
      scan: { pending: [debit('old', { merchantUpiId: 'chai@ybl' }), debit('pay', { occurredAt: at(MIN) })], signals: [signal('s1', 2 * MIN, { payeeUpiId: 'tea@okaxis' })] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'],
    },
    {
      case: 'the same signal id twice in one read: the second is a duplicate',
      scan: { pending: [debit('pay'), debit('next', { occurredAt: at(MIN) })], signals: [signal('s1', 2 * MIN), signal('s1', 2 * MIN)] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'], duplicates: 1,
    },
    {
      case: 'the same reference twice in one read from one source: the second is a duplicate',
      scan: { pending: [debit('pay'), debit('next', { occurredAt: at(MIN) })], signals: [signal('s1', 2 * MIN, { upiRef: R1 }), signal('s2', 3 * MIN, { upiRef: R1 })] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'], duplicates: 1,
    },
    {
      case: 'a cancelled payment is not pending',
      scan: { pending: [debit('pay', { status: 'cancelled' })], signals: [signal('s1', MIN)] },
      writes: ['save s1 unassigned'], confirmed: [],
    },
    {
      case: 'a pending payment beats an auto-confirmed one',
      scan: { pending: [debit('pay', { occurredAt: at(MIN) })], confirmed: [confirmed('auto', { verification: 'auto' })], signals: [signal('s1', 2 * MIN)] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'],
    },
    {
      case: 'cancelled while the scan read: its signal goes to To review',
      scan: { pending: [debit('pay')], signals: [signal('s1', MIN)] },
      outcomes: { 'match s1 -> pay confirmed sms': { kind: 'changed', current: debit('pay', { status: 'cancelled' }) } },
      writes: ['match s1 -> pay confirmed sms', 'save s1 unassigned'], confirmed: [],
    },
    {
      case: 'marked paid while the scan read: its signal raises it to sms',
      scan: { pending: [debit('pay')], signals: [signal('s1', MIN)] },
      outcomes: { 'match s1 -> pay confirmed sms': { kind: 'changed', current: confirmed('pay', { verification: 'manual' }) } },
      writes: ['match s1 -> pay confirmed sms', 'match s1 -> pay sms'], confirmed: [], upgraded: ['pay'],
    },
  ])('$case', ({ scan, outcomes, writes, confirmed: confirmedIds = [], upgraded = [], duplicates = 0 }) => {
    const { writes: got, summary } = run(input(scan), outcomes);
    expect(got).toEqual(writes);
    expect(ids(summary.confirmed)).toEqual(confirmedIds);
    expect(ids(summary.upgraded)).toEqual(upgraded);
    expect(summary.duplicates).toBe(duplicates);
  });
});

// SPEC.md section 12, late signals: a confirmed bapp payment is raised; an expense added by hand is joined.
describe('planScan: late signals and expenses added by hand', () => {
  it.each<{ case: string; scan: Partial<ScanInput>; writes: string[]; upgraded?: string[]; attached?: string[] }>([
    {
      case: 'a late SMS raises an auto-confirmed payment to sms',
      scan: { now: at(40 * MIN), confirmed: [confirmed('pay', { verification: 'auto' })], signals: [signal('s1', 20 * MIN, { upiRef: R1 })] },
      writes: ['match s1 -> pay sms'], upgraded: ['pay'],
    },
    {
      case: 'a late SMS raises a QR payment you marked as paid',
      scan: { confirmed: [confirmed('pay', { verification: 'manual' })], signals: [signal('s1', 2 * MIN)] },
      writes: ['match s1 -> pay sms'], upgraded: ['pay'],
    },
    {
      case: 'an SMS raises a payment a notification confirmed',
      scan: { confirmed: [confirmed('pay', { verification: 'notification', smsId: 'n-0' })], signals: [signal('s1', 2 * MIN, { upiRef: R1 })] },
      writes: ['match s1 -> pay sms'], upgraded: ['pay'],
    },
    {
      case: 'a notification does not lower a payment an SMS confirmed: it goes to To review',
      scan: { confirmed: [confirmed('pay', { verification: 'sms', upiRef: R1 })], signals: [signal('n-1', 2 * MIN)] },
      writes: ['save n-1 unassigned'],
    },
    {
      case: 'a payment an SMS already confirmed is not raised again by another SMS',
      scan: { confirmed: [confirmed('pay', { verification: 'sms', upiRef: R1, smsId: 's0' })], signals: [signal('s1', 2 * MIN, { upiRef: R2 })] },
      writes: ['save s1 unassigned'],
    },
    {
      case: 'an auto-confirmed payment with another reference is not raised',
      scan: { confirmed: [confirmed('pay', { verification: 'auto', upiRef: R2 })], signals: [signal('s1', 2 * MIN, { upiRef: R1 })] },
      writes: ['save s1 unassigned'],
    },
    {
      case: 'quick add ₹40, then a ₹40 notification 3 minutes later: it joins the expense',
      scan: { confirmed: [manual('quick')], signals: [signal('n-1', 3 * MIN, { amount: 4000, payeeName: 'Auto Stand' })] },
      writes: ['match n-1 -> quick notification'], attached: ['quick'],
    },
    {
      case: 'exactly 10 minutes after the expense still joins it',
      scan: { confirmed: [manual('quick')], signals: [signal('n-1', 10 * MIN, { amount: 4000, payeeName: 'Auto Stand' })] },
      writes: ['match n-1 -> quick notification'], attached: ['quick'],
    },
    {
      case: '10 minutes and 1 ms after the expense goes to To review',
      scan: { confirmed: [manual('quick')], signals: [signal('n-1', 10 * MIN + 1, { amount: 4000, payeeName: 'Auto Stand' })] },
      writes: ['save n-1 unassigned'],
    },
    {
      case: 'quick add, then two ₹40 notifications: only the first joins',
      scan: { confirmed: [manual('quick')], signals: [signal('n-1', 3 * MIN, { amount: 4000, payeeName: 'Auto Stand' }), signal('n-2', 5 * MIN, { amount: 4000, payeeName: 'Auto Stand' })] },
      writes: ['match n-1 -> quick notification', 'save n-2 unassigned'], attached: ['quick'],
    },
    {
      case: 'quick add, its notification, then its SMS: one entry, verification sms',
      scan: { confirmed: [manual('quick')], signals: [signal('n-1', 3 * MIN, { amount: 4000 }), signal('s1', 5 * MIN, { amount: 4000, upiRef: R1 })] },
      writes: ['match n-1 -> quick notification', 'pair s1 ~ n-1 -> quick sms'], attached: ['quick', 'quick'],
    },
  ])('$case', ({ scan, writes, upgraded = [], attached = [] }) => {
    const { writes: got, summary } = run(input(scan));
    expect(got).toEqual(writes);
    expect(ids(summary.upgraded)).toEqual(upgraded);
    expect(ids(summary.attached)).toEqual(attached);
  });
});

// SPEC.md section 5, duplicate rule: one payment, one entry. Every row of the table.
describe('planScan: duplicate rule', () => {
  const swiggy = { amount: 12000, payeeName: 'Swiggy' };
  it.each<{ case: string; scan: Partial<ScanInput>; outcomes?: Record<string, WriteOutcome>; writes: string[]; attached?: string[]; duplicates?: number }>([
    {
      case: 'notification, then SMS 4 minutes later with a reference: the SMS adds the reference, verification sms',
      scan: {
        saved: [saved('n-1', 0, { ...swiggy, status: 'assigned', entryId: 'added' })],
        entries: [confirmed('added', { amount: 12000, source: 'notification', verification: 'notification', merchantUpiId: null })],
        signals: [signal('s1', 4 * MIN, { ...swiggy, upiRef: R1 })],
      },
      writes: ['pair s1 ~ n-1 -> added sms'], attached: ['added'],
    },
    {
      case: 'the same two signals read in one scan: the notification is placed by brand, the SMS joins it',
      scan: { signals: [signal('s1', 4 * MIN, { ...swiggy, upiRef: R1 }), signal('n-1', 0, swiggy)] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food', 'pair s1 ~ n-1 -> e-n-1 sms'], attached: ['e-n-1'],
    },
    {
      case: 'SMS, then notification 30 seconds later: one entry from the SMS, still sms',
      scan: { signals: [signal('s1', 0, { ...swiggy, upiRef: R1 }), signal('n-1', 30_000, swiggy)] },
      writes: ['save s1 unassigned', 'assign s1 -> food', 'pair n-1 ~ s1 -> e-s1 sms'], attached: ['e-s1'],
    },
    {
      case: 'both arrive while bapp is closed, 20 seconds apart: the card choice for the first applies, the second joins',
      scan: { choices: [choice('c1', 0, 'travel')], signals: [signal('n-1', 0), signal('s1', 20_000, { upiRef: R1 })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> travel learn', 'pair s1 ~ n-1 -> e-n-1 sms', 'drop c1'], attached: ['e-n-1'],
    },
    {
      case: 'card choice for a notification in To review, SMS 6 minutes later: the pair is placed by the choice',
      scan: { saved: [saved('n-1', 0)], waiting: [saved('n-1', 0)], choices: [choice('c1', 0, 'food')], signals: [signal('s1', 6 * MIN, { upiRef: R1 })] },
      writes: ['pair s1 ~ n-1', 'assign n-1 -> food learn', 'drop c1'],
    },
    {
      case: 'two ₹20 notifications 1 minute apart, then two ₹20 SMS: each SMS pairs with one',
      scan: {
        signals: [
          signal('n-1', 0, { amount: 2000, payeeName: 'Swiggy' }), signal('n-2', MIN, { amount: 2000, payeeName: 'Swiggy' }),
          signal('s1', 3 * MIN, { amount: 2000, payeeName: 'Swiggy', upiRef: R1 }), signal('s2', 4 * MIN, { amount: 2000, payeeName: 'Swiggy', upiRef: R2 }),
        ],
      },
      writes: ['save n-1 unassigned', 'assign n-1 -> food', 'save n-2 unassigned', 'assign n-2 -> food', 'pair s1 ~ n-1 -> e-n-1 sms', 'pair s2 ~ n-2 -> e-n-2 sms'],
      attached: ['e-n-1', 'e-n-2'],
    },
    {
      case: 'two ₹20 payments, notification for the first only, SMS for both: two entries',
      scan: { signals: [signal('n-1', 0, { amount: 2000, ...{ payeeName: 'Swiggy' } }), signal('s1', 2 * MIN, { amount: 2000, payeeName: 'Swiggy', upiRef: R1 }), signal('s2', 3 * MIN, { amount: 2000, payeeName: 'Swiggy', upiRef: R2 })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food', 'pair s1 ~ n-1 -> e-n-1 sms', 'save s2 unassigned', 'assign s2 -> food'], attached: ['e-n-1'],
    },
    {
      case: 'references differ: two payments',
      scan: { signals: [signal('n-1', 0, { ...swiggy, upiRef: R1 }), signal('s1', MIN, { ...swiggy, upiRef: R2 })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food', 'save s1 unassigned', 'assign s1 -> food'],
    },
    {
      case: 'payee UPI IDs differ within 10 minutes: two payments',
      scan: { signals: [signal('n-1', 0, { ...swiggy, payeeUpiId: 'swiggy@icici' }), signal('s1', 2 * MIN, { ...swiggy, payeeUpiId: 'zomato@hdfcbank', upiRef: R1 })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food', 'save s1 unassigned', 'assign s1 -> food'],
    },
    {
      case: 'exactly 10 minutes apart with a reference missing: one payment',
      scan: { signals: [signal('n-1', 0, swiggy), signal('s1', 10 * MIN, { ...swiggy, upiRef: R1 })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food', 'pair s1 ~ n-1 -> e-n-1 sms'], attached: ['e-n-1'],
    },
    {
      case: 'SMS 25 minutes after a notification with no reference: two payments',
      scan: { now: at(30 * MIN), signals: [signal('n-1', 0, swiggy), signal('s1', 25 * MIN, { ...swiggy, upiRef: R1 })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food', 'save s1 unassigned', 'assign s1 -> food'],
    },
    {
      case: 'notification for a payment started in bapp confirms it, then the SMS raises it to sms',
      scan: { pending: [debit('pay')], signals: [signal('n-1', MIN), signal('s1', 3 * MIN, { payeeUpiId: 'tea@okaxis', upiRef: R1 })] },
      writes: ['match n-1 -> pay confirmed notification', 'pair s1 ~ n-1 -> pay sms'], attached: ['pay'],
    },
    {
      case: 'the same signal read twice: skipped by id',
      scan: { saved: [saved('n-1', 0, { status: 'assigned', entryId: 'added' })], signals: [signal('n-1', 0)] },
      writes: [], duplicates: 1,
    },
    {
      case: 'the same SMS under another id: skipped by its reference',
      scan: { saved: [saved('s1', 0, { upiRef: R1 })], signals: [signal('s9', MIN, { upiRef: R1 })] },
      writes: [], duplicates: 1,
    },
    {
      case: 'a notification with the reference of a saved SMS pairs with it instead',
      scan: { saved: [saved('s1', 0, { upiRef: R1, status: 'assigned', entryId: 'added' })], entries: [confirmed('added', { verification: 'sms', upiRef: R1 })], signals: [signal('n-1', 20 * MIN, { upiRef: R1 })] },
      writes: ['pair n-1 ~ s1 -> added sms'], attached: ['added'],
    },
    {
      case: 'a partner already paired takes no third signal from the same source pair',
      scan: { saved: [saved('n-1', 0, { pairedId: 's0', status: 'matched' })], signals: [signal('s1', MIN, { upiRef: R1 })] },
      writes: ['save s1 unassigned'],
    },
    {
      case: 'ticket 01 follow-up: the entry refunded while the scan read keeps its verification; the pair is still saved',
      scan: {
        saved: [saved('n-1', 0, { status: 'assigned', entryId: 'added' })],
        entries: [confirmed('added', { source: 'notification', verification: 'notification', merchantUpiId: null })],
        signals: [signal('s1', 4 * MIN, { upiRef: R1 })],
      },
      outcomes: { 'pair s1 ~ n-1 -> added sms': { kind: 'changed', current: confirmed('added', { status: 'cancelled', source: 'notification', verification: 'notification' }) } },
      writes: ['pair s1 ~ n-1 -> added sms', 'pair s1 ~ n-1'],
    },
    {
      case: 'a pair saved before by another scan: duplicate',
      scan: { saved: [saved('n-1', 0)], signals: [signal('s1', MIN, { upiRef: R1 })] },
      outcomes: { 'pair s1 ~ n-1': { kind: 'seen' } },
      writes: ['pair s1 ~ n-1'], duplicates: 1,
    },
    {
      case: 'Not a spend on the card for a notification in To review, then its SMS: the notification is ignored',
      scan: { saved: [saved('n-1', 0)], choices: [choice('c1', 0, null)], signals: [signal('s1', 3 * MIN, { upiRef: R1 })] },
      writes: ['pair s1 ~ n-1', 'ignore n-1', 'drop c1'],
    },
    {
      case: 'notification in To review, then an SMS with a remembered UPI ID: the pair is added there',
      scan: { saved: [saved('n-1', 0)], memory: [{ upiId: 'tea@okaxis', walletId: 'travel', lastName: 'Tea' }], signals: [signal('s1', 2 * MIN, { payeeUpiId: 'tea@okaxis', upiRef: R1 })] },
      writes: ['pair s1 ~ n-1', 'assign n-1 -> travel'],
    },
    {
      case: 'notification in To review, then an unknown SMS: still one To review row',
      scan: { saved: [saved('n-1', 0)], signals: [signal('s1', 2 * MIN, { upiRef: R1 })] },
      writes: ['pair s1 ~ n-1'],
    },
    {
      case: 'two ₹120 payments, the second in To review: the first SMS does not use up the second card choice',
      scan: {
        saved: [saved('n-1', 0, { ...swiggy, status: 'assigned', entryId: 'added' }), saved('n-2', MIN, { amount: 12000, payeeName: 'Bhola' })],
        entries: [confirmed('added', { amount: 12000, source: 'notification', verification: 'notification', merchantUpiId: null })],
        choices: [choice('c2', MIN, 'travel', { amount: 12000 })],
        signals: [signal('s1', 90_000, { ...swiggy, upiRef: R1 }), signal('s2', 2 * MIN, { amount: 12000, payeeName: 'Bhola', upiRef: R2 })],
      },
      writes: ['pair s1 ~ n-1 -> added sms', 'pair s2 ~ n-2', 'assign n-2 -> travel learn', 'drop c2'], attached: ['added'],
    },
  ])('$case', ({ scan, outcomes, writes, attached = [], duplicates = 0 }) => {
    const { writes: got, summary } = run(input(scan), outcomes);
    expect(got).toEqual(writes);
    expect(ids(summary.attached)).toEqual(attached);
    expect(summary.duplicates).toBe(duplicates);
  });
});

// Ticket 03: `payment_signals.entry_id` links only to a live entry (the repository refuses a missing
// one). A second signal links to its partner's entry only while that entry still exists.
describe('planScan: duplicate rule, the entry a pair links to', () => {
  const added = confirmed('added', { source: 'notification', verification: 'notification', merchantUpiId: null });
  it.each<{ case: string; scan: Partial<ScanInput>; outcomes?: Record<string, WriteOutcome>; links: (string | null)[] }>([
    {
      case: 'partner entry still there: the signal links to it',
      scan: { saved: [saved('n-1', 0, { status: 'assigned', entryId: 'added' })], entries: [added], signals: [signal('s1', 4 * MIN, { upiRef: R1 })] },
      links: ['added'],
    },
    {
      case: 'partner entry cancelled: the signal still links to it',
      scan: { saved: [saved('n-1', 0, { status: 'assigned', entryId: 'added' })], entries: [{ ...added, status: 'cancelled' }], signals: [signal('s1', 4 * MIN, { upiRef: R1 })] },
      links: ['added'],
    },
    {
      case: 'partner entry deleted before the scan: the signal links to none',
      scan: { saved: [saved('n-1', 0, { status: 'matched', entryId: 'gone' })], signals: [signal('s1', 4 * MIN, { upiRef: R1 })] },
      links: [null],
    },
    {
      case: 'partner entry deleted while the scan read: the retry links to none',
      scan: { saved: [saved('n-1', 0, { status: 'assigned', entryId: 'added' })], entries: [added], signals: [signal('s1', 4 * MIN, { upiRef: R1 })] },
      outcomes: { 'pair s1 ~ n-1 -> added sms': { kind: 'changed', current: null } },
      links: ['added', null],
    },
    {
      case: 'partner in To review: the signal links to none until it is placed',
      scan: { saved: [saved('n-1', 0)], signals: [signal('s1', 4 * MIN, { upiRef: R1 })] },
      links: [null],
    },
  ])('$case', ({ scan, outcomes = {}, links }) => {
    const left = new Map(Object.entries(outcomes));
    const got: (string | null)[] = [];
    const plan = planScan(input(scan));
    let step = plan.next();
    while (!step.done) {
      const write = step.value;
      if (write.kind === 'pair') got.push(write.signal.entryId);
      const forced = left.get(label(write));
      left.delete(label(write));
      step = plan.next(forced ?? (write.kind === 'assign' ? { kind: 'assigned', entry: assignedEntry(write), learned: write.learn } : { kind: 'saved' }));
    }
    expect(got).toEqual(links);
  });
});

// SPEC.md section 5, payments made outside bapp: 1 a card choice, 2 memory or brand, 3 To review.
describe('planScan: payments made outside bapp', () => {
  const tea = { upiId: 'tea@okaxis', walletId: 'travel', lastName: 'Tea' };
  it.each<{ case: string; scan: Partial<ScanInput>; outcomes?: Record<string, WriteOutcome>; writes: string[]; added?: string[]; unassigned?: string[]; skipped?: string[]; duplicates?: number }>([
    {
      case: 'step 1: your card choice adds it and remembers the payee',
      scan: { choices: [choice('c1', 0, 'travel')], signals: [signal('s1', 30_000)] },
      writes: ['save s1 unassigned', 'assign s1 -> travel learn', 'drop c1'], added: ['e-s1'],
    },
    {
      case: 'step 1: a choice the card made by memory or brand adds it without learning',
      scan: { choices: [choice('c1', 0, 'travel', { by: 'auto' })], signals: [signal('s1', 30_000)] },
      writes: ['save s1 unassigned', 'assign s1 -> travel', 'drop c1'], added: ['e-s1'],
    },
    {
      case: 'step 1: Not a spend saves it as ignored',
      scan: { choices: [choice('c1', 0, null)], signals: [signal('s1', 30_000)] },
      writes: ['save s1 ignored', 'drop c1'], skipped: ['s1'],
    },
    {
      case: 'step 1: a choice for an archived wallet falls back to memory',
      scan: { wallets: [...WALLETS, wallet('old', { archivedAt: at(-MIN) })], memory: [tea], choices: [choice('c1', 0, 'old')], signals: [signal('s1', 30_000, { payeeUpiId: 'TEA@okaxis' })] },
      writes: ['save s1 unassigned', 'assign s1 -> travel', 'drop c1'], added: ['e-s1'],
    },
    {
      case: 'step 1: a choice 2 minutes and 1 ms from the signal belongs to another payment',
      scan: { choices: [choice('c1', 0, 'travel')], signals: [signal('s1', 2 * MIN + 1)] },
      writes: ['save s1 unassigned'], unassigned: ['s1'],
    },
    {
      case: 'step 1: a choice is used once',
      scan: { choices: [choice('c1', 0, 'travel')], signals: [signal('s1', 0, { upiRef: R1 }), signal('s2', MIN, { upiRef: R2 })] },
      writes: ['save s1 unassigned', 'assign s1 -> travel learn', 'save s2 unassigned', 'assign s2 -> travel', 'drop c1'], added: ['e-s1', 'e-s2'],
    },
    {
      case: 'step 2: memory by payee UPI ID',
      scan: { memory: [tea], signals: [signal('s1', 0, { payeeUpiId: 'tea@okaxis' })] },
      writes: ['save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'],
    },
    {
      case: 'step 2: memory by payee name when the signal has no UPI ID',
      scan: { names: [{ nameKey: 'sharma tea stall', walletId: 'travel', lastName: 'Sharma Tea Stall' }], signals: [signal('n-1', 0, { payeeName: 'SHARMA TEA STALL' })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> travel'], added: ['e-n-1'],
    },
    {
      case: 'step 2: brand',
      scan: { signals: [signal('n-1', 0, { payeeName: 'Swiggy' })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food'], added: ['e-n-1'],
    },
    {
      case: 'step 2: a payee you picked earlier in the same scan is remembered',
      scan: { choices: [choice('c1', 0, 'travel')], signals: [signal('s1', 0, { payeeUpiId: 'chai@ybl' }), signal('s2', 5 * MIN, { amount: 5000, payeeUpiId: 'chai@ybl' })] },
      writes: ['save s1 unassigned', 'assign s1 -> travel learn', 'save s2 unassigned', 'assign s2 -> travel', 'drop c1'], added: ['e-s1', 'e-s2'],
    },
    {
      case: 'step 2: a payee whose memory write failed earlier in the scan is not remembered',
      scan: { choices: [choice('c1', 0, 'travel')], signals: [signal('s1', 0, { payeeUpiId: 'chai@ybl' }), signal('s2', 5 * MIN, { amount: 5000, payeeUpiId: 'chai@ybl' })] },
      outcomes: { 'assign s1 -> travel learn': { kind: 'assigned', entry: confirmed('e-s1', { walletId: 'travel', merchantUpiId: 'chai@ybl', smsId: 's1' }), learned: false } },
      writes: ['save s1 unassigned', 'assign s1 -> travel learn', 'save s2 unassigned', 'drop c1'], added: ['e-s1'], unassigned: ['s2'],
    },
    {
      case: 'step 3: nothing known goes to To review',
      scan: { signals: [signal('s1', 0)] },
      writes: ['save s1 unassigned'], unassigned: ['s1'],
    },
    {
      case: 'rule 4: a pending bapp payment of another amount nearby keeps a brand payee in To review',
      scan: { pending: [debit('pay', { amount: 50000 })], signals: [signal('n-1', MIN, { payeeName: 'Swiggy', amount: 12000 })] },
      writes: ['save n-1 unassigned'], unassigned: ['n-1'],
    },
    {
      // The deleted second matcher counted this payment as confirmed, because it ignored pairing.
      case: 'rule 4: an SMS that pairs with a waiting notification does not confirm the pending payment it also fits, so the pair stays in To review',
      scan: { pending: [debit('pay')], saved: [saved('n-1', 0, { payeeName: 'Swiggy' })], signals: [signal('s1', MIN, { payeeName: 'Swiggy', upiRef: R1 })] },
      writes: ['pair s1 ~ n-1'],
    },
    {
      case: 'rule 4: a pending payment this read confirms does not hold back another signal',
      scan: { pending: [debit('pay')], signals: [signal('n-1', MIN, { payeeName: 'Swiggy', amount: 12000 }), signal('s1', 2 * MIN, { payeeUpiId: 'tea@okaxis' })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food', 'match s1 -> pay confirmed sms'], added: ['e-n-1'],
    },
    {
      case: 'a card choice is used up by a pending payment the signal confirms',
      scan: { pending: [debit('pay')], choices: [choice('c1', MIN, 'travel')], signals: [signal('s1', MIN)] },
      writes: ['match s1 -> pay confirmed sms', 'drop c1'],
    },
    {
      case: 'section 12: a choice made after its signal went to To review applies at the next scan',
      scan: { waiting: [saved('w1', 0)], choices: [choice('c1', 0, 'travel')] },
      writes: ['assign w1 -> travel learn', 'drop c1'], added: ['e-w1'],
    },
    {
      case: 'section 12: Not a spend for a signal waiting in To review ignores it',
      scan: { waiting: [saved('w1', 0)], choices: [choice('c1', 0, null)] },
      writes: ['ignore w1', 'drop c1'], skipped: ['w1'],
    },
    {
      case: 'a choice that matched nothing for over a day is dropped',
      scan: { choices: [choice('old', -25 * 60 * MIN, 'travel'), choice('new', 0, 'travel', { amount: 1 })] },
      writes: ['drop old'],
    },
    {
      case: 'a write that finds the signal assigned or its reference used leaves it in To review',
      scan: { signals: [signal('n-1', 0, { payeeName: 'Swiggy' })] },
      outcomes: { 'assign n-1 -> food': { kind: 'failed' } },
      writes: ['save n-1 unassigned', 'assign n-1 -> food'], unassigned: ['n-1'],
    },
    {
      case: 'a signal another scan saved first is a duplicate',
      scan: { signals: [signal('s1', 0)] },
      outcomes: { 'save s1 unassigned': { kind: 'seen' } },
      writes: ['save s1 unassigned'], duplicates: 1,
    },
  ])('$case', ({ scan, outcomes, writes, added = [], unassigned = [], skipped = [], duplicates = 0 }) => {
    const { writes: got, summary } = run(input(scan), outcomes);
    expect(got).toEqual(writes);
    expect(ids(summary.added)).toEqual(added);
    expect(ids(summary.unassigned)).toEqual(unassigned);
    expect(ids(summary.skipped)).toEqual(skipped);
    expect(summary.duplicates).toBe(duplicates);
  });
});

// SPEC.md section 5, outcomes: no match within 30 minutes. Section 12: cancelled while the scan read.
describe('planScan: auto-confirm', () => {
  it.each<{ case: string; scan: Partial<ScanInput>; outcomes?: Record<string, WriteOutcome>; writes: string[]; autoConfirmed: string[] }>([
    { case: 'exactly 30 minutes old: auto-confirmed', scan: { now: at(30 * MIN), pending: [debit('pay')] }, writes: ['auto-confirm pay'], autoConfirmed: ['pay'] },
    { case: '1 ms short of 30 minutes: still pending', scan: { now: at(30 * MIN - 1), pending: [debit('pay')] }, writes: [], autoConfirmed: [] },
    {
      case: 'oldest first',
      scan: { now: at(60 * MIN), pending: [debit('b', { occurredAt: at(MIN) }), debit('a')] },
      writes: ['auto-confirm a', 'auto-confirm b'], autoConfirmed: ['a', 'b'],
    },
    {
      case: 'cancelled while the scan read: not auto-confirmed',
      scan: { now: at(31 * MIN), pending: [debit('pay')] },
      outcomes: { 'auto-confirm pay': { kind: 'changed', current: debit('pay', { status: 'cancelled' }) } },
      writes: ['auto-confirm pay'], autoConfirmed: [],
    },
    {
      case: 'the app was closed for a day: its waiting signal matches before auto-confirm',
      scan: { now: at(24 * 60 * MIN), pending: [debit('pay')], signals: [signal('s1', MIN)] },
      writes: ['match s1 -> pay confirmed sms'], autoConfirmed: [],
    },
    { case: 'nothing pending and nothing read: no writes', scan: {}, writes: [], autoConfirmed: [] },
  ])('$case', ({ scan, outcomes, writes, autoConfirmed }) => {
    const { writes: got, summary } = run(input(scan), outcomes);
    expect(got).toEqual(writes);
    expect(ids(summary.autoConfirmed)).toEqual(autoConfirmed);
  });
});

// SPEC.md section 5, when it runs: tracked accounts apply to every signal that names an account.
// Section 12: a debit from an ignored account is dropped, no card, not in To review; a debit with
// no account and two tracked accounts at that bank goes to To review.
describe('planScan: tracked accounts', () => {
  const account = (last4: string, state: TrackedAccount['state'], bankId = 'hdfc'): TrackedAccount => ({ bankId, last4, state, firstSeenAt: at(-60 * MIN) });
  const MINE = account('1234', 'tracked');
  const PARENT = account('5678', 'ignored');
  const NEW = account('9999', 'undecided');
  const SECOND = account('2468', 'tracked');
  const tea = { upiId: 'tea@okaxis', walletId: 'travel', lastName: 'Tea' };
  /** An HDFC SMS naming account `last4` (null: names none), ₹200 to tea@okaxis. */
  const hdfc = (id: string, ms: number, last4: string | null, over: Partial<ReadSignal> = {}) => signal(id, ms, { bankId: 'hdfc', accountLast4: last4, payeeUpiId: 'tea@okaxis', ...over });

  it.each<{ case: string; scan: Partial<ScanInput>; writes: string[]; added?: string[]; unassigned?: string[]; held?: string[]; dropped?: string[]; confirmed?: string[] }>([
    {
      case: 'tracked account: placed by memory',
      scan: { picked: true, accounts: [MINE, PARENT], memory: [tea], signals: [hdfc('s1', 0, '1234')] },
      writes: ['save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'],
    },
    {
      case: 'tracked account: confirms a pending payment',
      scan: { picked: true, accounts: [MINE], pending: [debit('pay')], signals: [hdfc('s1', MIN, '1234')] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'],
    },
    {
      case: 'ignored account: dropped, not placed by memory, not in To review',
      scan: { picked: true, accounts: [MINE, PARENT], memory: [tea], signals: [hdfc('s1', 0, '5678')] },
      writes: ['save s1 ignored'], dropped: ['s1'],
    },
    {
      case: 'ignored account: does not confirm a pending payment',
      scan: { picked: true, accounts: [MINE, PARENT], pending: [debit('pay')], signals: [hdfc('s1', MIN, '5678')] },
      writes: ['save s1 ignored'], dropped: ['s1'], confirmed: [],
    },
    {
      case: 'ignored account: its card choice is used up, not placed',
      scan: { picked: true, accounts: [PARENT], choices: [choice('c1', 0, 'travel')], signals: [hdfc('s1', 30_000, '5678')] },
      writes: ['save s1 ignored', 'drop c1'], dropped: ['s1'],
    },
    {
      case: 'ignored account: its card choice is not given to another payment of the same amount',
      scan: { picked: true, accounts: [MINE, PARENT], choices: [choice('c1', 0, 'travel')], signals: [hdfc('s1', 30_000, '5678'), hdfc('s2', MIN, '1234', { payeeUpiId: 'cab@ybl' })] },
      writes: ['save s1 ignored', 'save s2 unassigned', 'drop c1'], dropped: ['s1'], unassigned: ['s2'],
    },
    {
      case: 'undecided account: its card choice is used up, not given to another payment',
      scan: { picked: true, accounts: [MINE, NEW], choices: [choice('c1', 0, 'travel')], signals: [hdfc('s1', 30_000, '9999'), hdfc('s2', MIN, '1234', { payeeUpiId: 'cab@ybl' })] },
      writes: ['save s1 held', 'save s2 unassigned', 'drop c1'], held: ['s1'], unassigned: ['s2'],
    },
    {
      case: 'undecided account: held, not placed by memory',
      scan: { picked: true, accounts: [MINE, NEW], memory: [tea], signals: [hdfc('s1', 0, '9999')] },
      writes: ['save s1 held'], held: ['s1'],
    },
    {
      case: 'account never seen, after the pick: noted and held',
      scan: { picked: true, accounts: [MINE], memory: [tea], signals: [hdfc('s1', 0, '4444')] },
      writes: ['note hdfc:4444', 'save s1 held'], held: ['s1'],
    },
    {
      case: 'account never seen, before the pick: noted and counted',
      scan: { picked: false, accounts: [], memory: [tea], signals: [hdfc('s1', 0, '4444')] },
      writes: ['note hdfc:4444', 'save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'],
    },
    {
      case: 'before the pick, an ignored account still counts',
      scan: { picked: false, accounts: [PARENT], memory: [tea], signals: [hdfc('s1', 0, '5678')] },
      writes: ['save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'],
    },
    {
      case: 'two debits from one new account: noted once, both held',
      scan: { picked: true, accounts: [MINE], signals: [hdfc('s1', 0, '4444', { upiRef: R1 }), hdfc('s2', MIN, '4444', { upiRef: R2 })] },
      writes: ['note hdfc:4444', 'save s1 held', 'save s2 held'], held: ['s1', 's2'],
    },
    {
      case: 'same digits at another bank is a new account',
      scan: { picked: true, accounts: [MINE], signals: [hdfc('s1', 0, '1234', { bankId: 'sbi' })] },
      writes: ['note sbi:1234', 'save s1 held'], held: ['s1'],
    },
    {
      case: 'no account, one tracked at that bank: placed by memory',
      scan: { picked: true, accounts: [MINE, PARENT, NEW], memory: [tea], signals: [hdfc('s1', 0, null)] },
      writes: ['save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'],
    },
    {
      case: 'no account, two tracked at that bank: To review even with memory',
      scan: { picked: true, accounts: [MINE, SECOND], memory: [tea], signals: [hdfc('s1', 0, null)] },
      writes: ['save s1 unassigned'], unassigned: ['s1'],
    },
    {
      case: 'no account, two tracked: a pending payment you started is still confirmed',
      scan: { picked: true, accounts: [MINE, SECOND], pending: [debit('pay')], signals: [hdfc('s1', MIN, null)] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'],
    },
    {
      case: 'no account, two tracked: your card choice still places it',
      scan: { picked: true, accounts: [MINE, SECOND], choices: [choice('c1', 0, 'travel')], signals: [hdfc('s1', 30_000, null)] },
      writes: ['save s1 unassigned', 'assign s1 -> travel learn', 'drop c1'], added: ['e-s1'],
    },
    {
      case: 'no bank (a UPI notification): counts after the pick',
      scan: { picked: true, accounts: [PARENT], memory: [tea], signals: [signal('n-1', 0, { payeeUpiId: 'tea@okaxis' })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> travel'], added: ['e-n-1'],
    },
    {
      case: 'a notification for a payment from an ignored account pairs with it and is not counted',
      scan: { picked: true, accounts: [PARENT], memory: [tea], saved: [saved('s1', 0, { bankId: 'hdfc', accountLast4: '5678', payeeUpiId: 'tea@okaxis', status: 'ignored' })], signals: [signal('n-1', MIN, { payeeUpiId: 'tea@okaxis' })] },
      writes: ['pair n-1 ~ s1'],
    },
    {
      case: 'a notification read before an ignored account\'s SMS in one scan pairs with it and is not counted',
      scan: { picked: true, accounts: [PARENT], memory: [tea], signals: [signal('n-1', 0, { payeeUpiId: 'tea@okaxis' }), hdfc('s1', 30_000, '5678')] },
      writes: ['save s1 ignored', 'pair n-1 ~ s1'], dropped: ['s1'],
    },
    {
      case: 'a notification read before an ignored account\'s SMS does not confirm a pending payment',
      scan: { picked: true, accounts: [PARENT], pending: [debit('pay')], signals: [signal('n-1', 30_000, { payeeUpiId: 'tea@okaxis' }), hdfc('s1', MIN, '5678')] },
      writes: ['save s1 ignored', 'pair n-1 ~ s1'], dropped: ['s1'], confirmed: [],
    },
    {
      case: 'a notification in To review from an earlier scan leaves To review with the ignored SMS it pairs with',
      scan: { picked: true, accounts: [PARENT], saved: [saved('n-1', 0, { source: 'notification', app: 'gpay', sender: 'GPay', payeeUpiId: 'tea@okaxis' })], signals: [hdfc('s1', 30_000, '5678')] },
      writes: ['pair s1 ~ n-1 ignored (partner ignored)'], dropped: ['s1'],
    },
    {
      case: 'a notification in To review is held with the undecided account\'s SMS it pairs with',
      scan: { picked: true, accounts: [NEW], saved: [saved('n-1', 0, { source: 'notification', app: 'gpay', sender: 'GPay', payeeUpiId: 'tea@okaxis' })], signals: [hdfc('s1', 30_000, '9999')] },
      writes: ['pair s1 ~ n-1 held (partner held)'], held: ['s1'],
    },
    {
      case: 'a notification already placed: the ignored SMS links to it and its entry stays',
      scan: { picked: true, accounts: [PARENT], saved: [saved('n-1', 0, { source: 'notification', app: 'gpay', sender: 'GPay', payeeUpiId: 'tea@okaxis', status: 'assigned', entryId: 'e-n-1' })], signals: [hdfc('s1', 30_000, '5678')] },
      writes: ['pair s1 ~ n-1 ignored'], dropped: ['s1'],
    },
    {
      case: 'an SMS and an email from one undecided account for one payment: both held, linked once',
      scan: { picked: true, accounts: [NEW], signals: [hdfc('s1', 0, '9999', { upiRef: R1 }), hdfc('e-1', 30_000, '9999', { upiRef: R1, source: 'email', sender: 'HDFC Bank' })] },
      writes: ['save s1 held', 'pair e-1 ~ s1 held'], held: ['s1', 'e-1'],
    },
    {
      case: 'an email in To review from a tracked account is not taken by an ignored account\'s SMS of the same amount',
      scan: { picked: true, accounts: [MINE, PARENT], saved: [saved('e-1', 0, { source: 'email', sender: 'HDFC Bank', bankId: 'hdfc', accountLast4: '1234' })], signals: [hdfc('s1', 30_000, '5678')] },
      writes: ['save s1 ignored'], dropped: ['s1'],
    },
    {
      case: 'an email with no account in To review pairs with the held SMS from its bank',
      scan: { picked: true, accounts: [MINE, SECOND, NEW], saved: [saved('e-1', 0, { source: 'email', sender: 'HDFC Bank', bankId: 'hdfc', accountLast4: null })], signals: [hdfc('s1', 30_000, '9999')] },
      writes: ['pair s1 ~ e-1 held (partner held)'], held: ['s1'],
    },
    {
      case: 'a tracked account\'s SMS does not pair with an ignored email from another account of the same amount',
      scan: { picked: true, accounts: [MINE, PARENT], memory: [tea], saved: [saved('e-1', 0, { source: 'email', sender: 'HDFC Bank', bankId: 'hdfc', accountLast4: '5678', status: 'ignored' })], signals: [hdfc('s1', 30_000, '1234')] },
      writes: ['save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'],
    },
    {
      case: 'a held SMS read again: skipped as a repeat',
      scan: { picked: true, accounts: [NEW], saved: [saved('s1', 0, { bankId: 'hdfc', accountLast4: '9999', status: 'held' })], signals: [hdfc('s1', 0, '9999')] },
      writes: [],
    },
  ])('$case', ({ scan, writes, added = [], unassigned = [], held = [], dropped = [], confirmed: confirmedIds = [] }) => {
    const { writes: got, summary } = run(input(scan));
    expect(got).toEqual(writes);
    expect(ids(summary.added)).toEqual(added);
    expect(ids(summary.unassigned)).toEqual(unassigned);
    expect(ids(summary.held)).toEqual(held);
    expect(ids(summary.dropped)).toEqual(dropped);
    expect(ids(summary.confirmed)).toEqual(confirmedIds);
  });
});

describe('scanWindows', () => {
  it.each<{ case: string; signals: ReadSignal[]; expected: ReturnType<typeof scanWindows> }>([
    { case: 'no signals: nothing to load', signals: [], expected: null },
    {
      case: 'saved signals within 10 minutes, confirmed debits from 30 minutes before the first to 1 minute after the last',
      signals: [signal('s2', 5 * MIN), signal('s1', 0)],
      expected: { saved: { from: at(-10 * MIN), to: at(15 * MIN) }, confirmed: { from: at(-30 * MIN), to: at(6 * MIN) } },
    },
  ])('$case', ({ signals, expected }) => {
    expect(scanWindows(signals)).toEqual(expected);
  });
});
