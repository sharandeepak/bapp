import type { TrackedAccount } from '@/types/accounts';
import type { Entry, Wallet } from '@/types/ledger';
import { NO_ORIGIN, type PaymentSignal, type CardChoice } from '@/types/payments';
import type { ReadSignal } from '@/types/signals';

import { planRelease, planScan, scanWindows, type ScanInput, type ScanSummary, type ScanWrite, type WriteOutcome } from './scan-planner';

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

/** A signal `ms` after T0: ₹200 to "Tea" with no UPI ID or reference. Ids starting `n-` are notifications, `e-` bank emails. */
function signal(id: string, ms: number, over: Partial<ReadSignal> = {}): ReadSignal {
  const notification = id.startsWith('n-');
  const email = id.startsWith('e-');
  return {
    id, source: notification ? 'notification' : email ? 'email' : 'sms', app: notification ? 'gpay' : null, sender: notification ? 'GPay' : email ? 'HDFC Bank' : 'AX-HDFCBK',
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
  now: NOW, signals: [], saved: [], entries: [], pending: [], confirmed: [], choices: [], waiting: [], wallets: WALLETS, accounts: [], picked: false, ...over,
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
      return `assign ${w.signal.id} -> ${w.wallet.id}`;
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
    verification: w.signal.source, merchantUpiId: w.signal.payeeUpiId, merchantName: w.signal.payeeName, upiRef: w.signal.upiRef, smsId: w.signal.id,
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
    const outcome: WriteOutcome = forced ?? (write.kind === 'assign' ? { kind: 'assigned', entry: assignedEntry(write) } : { kind: 'saved' });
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
      writes: ['save n-1 unassigned', 'assign n-1 -> travel', 'pair s1 ~ n-1 -> e-n-1 sms', 'drop c1'], attached: ['e-n-1'],
    },
    {
      case: 'card choice for a notification in To review, SMS 6 minutes later: the pair is placed by the choice',
      scan: { saved: [saved('n-1', 0)], waiting: [saved('n-1', 0)], choices: [choice('c1', 0, 'food')], signals: [signal('s1', 6 * MIN, { upiRef: R1 })] },
      writes: ['pair s1 ~ n-1', 'assign n-1 -> food', 'drop c1'],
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
      case: 'notification in To review, then an SMS with a brand UPI ID: the pair is added there',
      scan: { saved: [saved('n-1', 0)], signals: [signal('s1', 2 * MIN, { payeeUpiId: 'uber@okaxis', upiRef: R1 })] },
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
      writes: ['pair s1 ~ n-1 -> added sms', 'pair s2 ~ n-2', 'assign n-2 -> travel', 'drop c2'], attached: ['added'],
    },
  ])('$case', ({ scan, outcomes, writes, attached = [], duplicates = 0 }) => {
    const { writes: got, summary } = run(input(scan), outcomes);
    expect(got).toEqual(writes);
    expect(ids(summary.attached)).toEqual(attached);
    expect(summary.duplicates).toBe(duplicates);
  });
});

// Ticket 11, .scratch/bank-email/spec.md "Signal pipeline changes": a payment can have up to three
// signals, each source pairing one to one with each other source, by signal time. SPEC.md section 5,
// duplicate table, the bank email rows.
describe('planScan: duplicate rule with bank email', () => {
  const swiggy = { amount: 12000, payeeName: 'Swiggy' };
  const ADDED = confirmed('added', { amount: 12000, source: 'sms', verification: 'sms', merchantUpiId: null, smsId: 's1' });
  /** A notification and its SMS (reference R1), paired and added to `added` by an earlier scan. */
  const PAIR = [
    saved('n-1', 0, { ...swiggy, status: 'assigned', entryId: 'added', pairedId: 's1', upiRef: R1 }),
    saved('s1', MIN, { ...swiggy, status: 'matched', entryId: 'added', pairedId: 'n-1', upiRef: R1 }),
  ];
  const PAIRED_ENTRY = confirmed('added', { amount: 12000, source: 'notification', verification: 'sms', upiRef: R1, merchantUpiId: null, smsId: 'n-1' });
  it.each<{
    case: string; scan: Partial<ScanInput>; writes: string[]; attached?: string[]; confirmed?: string[]; upgraded?: string[];
    /** The last entry the scan joined, as it is after the scan. */
    filled?: Partial<Entry>;
  }>([
    {
      case: 'email, then SMS in one scan: one entry from the email, the SMS joins it, verification stays email',
      scan: { signals: [signal('e-1', 0, { ...swiggy, upiRef: R1 }), signal('s1', 2 * MIN, { ...swiggy, upiRef: R1 })] },
      writes: ['save e-1 unassigned', 'assign e-1 -> food', 'pair s1 ~ e-1 -> e-e-1 email'], attached: ['e-e-1'],
    },
    {
      case: 'SMS, then its email 3 minutes later: the email joins, verification stays sms, the reference and UPI ID are filled',
      scan: { saved: [saved('s1', 0, { ...swiggy, status: 'assigned', entryId: 'added' })], entries: [ADDED], signals: [signal('e-1', 3 * MIN, { ...swiggy, upiRef: R1, payeeUpiId: 'swiggy@icici' })] },
      writes: ['pair e-1 ~ s1 -> added sms'], attached: ['added'], filled: { verification: 'sms', upiRef: R1, merchantUpiId: 'swiggy@icici' },
    },
    {
      case: 'notification, then its email: the email joins and raises verification to email',
      scan: {
        saved: [saved('n-1', 0, { ...swiggy, status: 'assigned', entryId: 'added' })],
        entries: [confirmed('added', { amount: 12000, source: 'notification', verification: 'notification', merchantUpiId: null, smsId: 'n-1' })],
        signals: [signal('e-1', 4 * MIN, { ...swiggy, upiRef: R1 })],
      },
      writes: ['pair e-1 ~ n-1 -> added email'], attached: ['added'], filled: { verification: 'email', upiRef: R1 },
    },
    {
      case: 'all three: notification and SMS paired, then the email joins the pair, no second entry',
      scan: { saved: PAIR, entries: [PAIRED_ENTRY], signals: [signal('e-1', 2 * MIN, { ...swiggy, upiRef: R1 })] },
      writes: ['pair e-1 ~ n-1 -> added sms'], attached: ['added'], filled: { verification: 'sms', upiRef: R1 },
    },
    {
      case: 'all three: email and notification paired, then the SMS joins, verification stays email',
      scan: {
        saved: [
          saved('e-1', 0, { ...swiggy, status: 'assigned', entryId: 'added', pairedId: 'n-1', upiRef: R1 }),
          saved('n-1', 30_000, { ...swiggy, status: 'matched', entryId: 'added', pairedId: 'e-1' }),
        ],
        entries: [confirmed('added', { amount: 12000, source: 'email', verification: 'email', upiRef: R1, merchantUpiId: null, smsId: 'e-1' })],
        signals: [signal('s1', 2 * MIN, { ...swiggy, upiRef: R1 })],
      },
      writes: ['pair s1 ~ e-1 -> added email'], attached: ['added'], filled: { verification: 'email' },
    },
    {
      case: 'all three in one scan, notification first: one entry, verification sms',
      scan: { signals: [signal('n-1', 0, swiggy), signal('s1', MIN, { ...swiggy, upiRef: R1 }), signal('e-1', 2 * MIN, { ...swiggy, upiRef: R1 })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food', 'pair s1 ~ n-1 -> e-n-1 sms', 'pair e-1 ~ n-1 -> e-n-1 sms'], attached: ['e-n-1', 'e-n-1'],
    },
    {
      case: 'all three in one scan, email first: one entry, verification stays email',
      scan: { signals: [signal('s1', MIN, { ...swiggy, upiRef: R1 }), signal('n-1', 30_000, swiggy), signal('e-1', 0, { ...swiggy, upiRef: R1 })] },
      writes: ['save e-1 unassigned', 'assign e-1 -> food', 'pair n-1 ~ e-1 -> e-e-1 email', 'pair s1 ~ e-1 -> e-e-1 email'], attached: ['e-e-1', 'e-e-1'],
    },
    {
      case: 'all three for a payment started in bapp: the notification confirms it, the SMS raises it, the email joins',
      scan: { pending: [debit('pay')], signals: [signal('n-1', MIN), signal('s1', 2 * MIN, { payeeUpiId: 'tea@okaxis', upiRef: R1 }), signal('e-1', 3 * MIN, { payeeUpiId: 'tea@okaxis', upiRef: R1 })] },
      writes: ['match n-1 -> pay confirmed notification', 'pair s1 ~ n-1 -> pay sms', 'pair e-1 ~ n-1 -> pay sms'], confirmed: ['pay'], attached: ['pay', 'pay'],
    },
    {
      case: 'a bank email for a payment started in bapp confirms it with verification email',
      scan: { pending: [debit('pay')], signals: [signal('e-1', MIN, { payeeUpiId: 'tea@okaxis', upiRef: R1 })] },
      writes: ['match e-1 -> pay confirmed email'], confirmed: ['pay'],
    },
    {
      case: 'a payment its email confirmed: the SMS joins and keeps verification email',
      scan: { saved: [saved('e-1', MIN, { status: 'matched', entryId: 'pay', upiRef: R1 })], entries: [confirmed('pay', { verification: 'email', upiRef: R1, smsId: 'e-1' })], signals: [signal('s1', 90_000, { upiRef: R1 })] },
      writes: ['pair s1 ~ e-1 -> pay email'], attached: ['pay'],
    },
    {
      case: 'SPEC.md section 12: email fetched 2 hours late, signal time 1 minute after the payment, raises the auto-confirmed payment to email',
      scan: { now: at(120 * MIN), confirmed: [confirmed('pay', { verification: 'auto', resolvedAt: at(30 * MIN) })], signals: [signal('e-1', MIN, { payeeUpiId: 'tea@okaxis', upiRef: R1 })] },
      writes: ['match e-1 -> pay email'], upgraded: ['pay'],
    },
    {
      case: 'email fetched 2 hours late with a signal time 30 minutes and 1 ms after the payment: To review',
      scan: { now: at(120 * MIN), confirmed: [confirmed('pay', { verification: 'auto', resolvedAt: at(30 * MIN) })], signals: [signal('e-1', 30 * MIN + 1, { upiRef: R1 })] },
      writes: ['save e-1 unassigned'],
    },
    {
      case: 'two ₹20 payments 1 minute apart, emails only: two entries',
      scan: { signals: [signal('e-1', 0, { ...swiggy, amount: 2000, upiRef: R1 }), signal('e-2', MIN, { ...swiggy, amount: 2000, upiRef: R2 })] },
      writes: ['save e-1 unassigned', 'assign e-1 -> food', 'save e-2 unassigned', 'assign e-2 -> food'],
    },
    {
      case: 'SBI-style: two ₹20 emails 1 minute apart with no reference: two entries',
      scan: { signals: [signal('e-1', 0, { ...swiggy, amount: 2000 }), signal('e-2', MIN, { ...swiggy, amount: 2000 })] },
      writes: ['save e-1 unassigned', 'assign e-1 -> food', 'save e-2 unassigned', 'assign e-2 -> food'],
    },
    {
      case: 'two ₹20 payments, SMS and email for both: each email pairs with its own SMS by reference',
      scan: {
        signals: [
          signal('s1', 0, { ...swiggy, amount: 2000, upiRef: R1 }), signal('s2', MIN, { ...swiggy, amount: 2000, upiRef: R2 }),
          signal('e-2', 2 * MIN, { ...swiggy, amount: 2000, upiRef: R2 }), signal('e-1', 3 * MIN, { ...swiggy, amount: 2000, upiRef: R1 }),
        ],
      },
      writes: ['save s1 unassigned', 'assign s1 -> food', 'save s2 unassigned', 'assign s2 -> food', 'pair e-2 ~ s2 -> e-s2 sms', 'pair e-1 ~ s1 -> e-s1 sms'],
      attached: ['e-s2', 'e-s1'],
    },
    {
      case: 'SBI-style: two ₹20 payments, SMS and email for both, no references: each email pairs with one SMS, oldest first',
      scan: { signals: [signal('s1', 0, { ...swiggy, amount: 2000 }), signal('s2', MIN, { ...swiggy, amount: 2000 }), signal('e-1', 2 * MIN, { ...swiggy, amount: 2000 }), signal('e-2', 3 * MIN, { ...swiggy, amount: 2000 })] },
      writes: ['save s1 unassigned', 'assign s1 -> food', 'save s2 unassigned', 'assign s2 -> food', 'pair e-1 ~ s1 -> e-s1 sms', 'pair e-2 ~ s2 -> e-s2 sms'],
      attached: ['e-s1', 'e-s2'],
    },
    {
      case: 'references differ: SMS and email are two payments',
      scan: { signals: [signal('s1', 0, { ...swiggy, upiRef: R1 }), signal('e-1', MIN, { ...swiggy, upiRef: R2 })] },
      writes: ['save s1 unassigned', 'assign s1 -> food', 'save e-1 unassigned', 'assign e-1 -> food'],
    },
    {
      case: 'references differ: an email whose reference differs from the SMS paired with a notification is another payment',
      scan: { signals: [signal('n-1', 0, swiggy), signal('s1', MIN, { ...swiggy, upiRef: R1 }), signal('e-1', 2 * MIN, { ...swiggy, upiRef: R2 })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food', 'pair s1 ~ n-1 -> e-n-1 sms', 'save e-1 unassigned', 'assign e-1 -> food'], attached: ['e-n-1'],
    },
    {
      case: 'SBI-style email with no reference pairs with the SMS by amount, 10 minutes after',
      scan: { signals: [signal('s1', 0, { ...swiggy, upiRef: R1 }), signal('e-1', 10 * MIN, swiggy)] },
      writes: ['save s1 unassigned', 'assign s1 -> food', 'pair e-1 ~ s1 -> e-s1 sms'], attached: ['e-s1'],
    },
    {
      case: 'SBI-style email with no reference 10 minutes and 1 ms after the SMS: two payments',
      scan: { now: at(20 * MIN), signals: [signal('s1', 0, { ...swiggy, upiRef: R1 }), signal('e-1', 10 * MIN + 1, swiggy)] },
      writes: ['save s1 unassigned', 'assign s1 -> food', 'save e-1 unassigned', 'assign e-1 -> food'],
    },
    {
      case: 'SBI-style email with no reference joins a notification and SMS pair within 10 minutes of the notification',
      scan: { saved: PAIR, entries: [PAIRED_ENTRY], signals: [signal('e-1', 8 * MIN, swiggy)] },
      writes: ['pair e-1 ~ n-1 -> added sms'], attached: ['added'],
    },
    {
      case: 'one to one per source: a second SMS with no reference does not join a notification and SMS pair',
      scan: { saved: PAIR, entries: [PAIRED_ENTRY], signals: [signal('s2', 2 * MIN, swiggy)] },
      writes: ['save s2 unassigned', 'assign s2 -> food'],
    },
    {
      case: 'one to one per source: a second email does not join a group that has one',
      scan: { saved: [...PAIR, saved('e-1', 2 * MIN, { ...swiggy, status: 'matched', entryId: 'added', pairedId: 'n-1' })], entries: [PAIRED_ENTRY], signals: [signal('e-2', 3 * MIN, swiggy)] },
      writes: ['save e-2 unassigned', 'assign e-2 -> food'],
    },
    {
      case: 'a group whose linked signal was not loaded takes no third signal',
      scan: { saved: [saved('n-1', 0, { ...swiggy, status: 'assigned', entryId: 'added', pairedId: 's0' })], entries: [PAIRED_ENTRY], signals: [signal('e-1', MIN, swiggy)] },
      writes: ['save e-1 unassigned', 'assign e-1 -> food'],
    },
    {
      case: 'the email names another account than the SMS paired with a notification: another payment',
      scan: { signals: [signal('n-1', 0, swiggy), signal('s1', MIN, { ...swiggy, upiRef: R1, bankId: 'hdfc', accountLast4: '1234' }), signal('e-1', 2 * MIN, { ...swiggy, bankId: 'hdfc', accountLast4: '5678' })] },
      writes: ['note hdfc:1234', 'note hdfc:5678', 'save n-1 unassigned', 'assign n-1 -> food', 'pair s1 ~ n-1 -> e-n-1 sms', 'save e-1 unassigned', 'assign e-1 -> food'], attached: ['e-n-1'],
    },
    {
      case: 'a pair in To review, then an email with a brand UPI ID: the email joins and the pair is added there',
      scan: {
        saved: [saved('n-1', 0, { pairedId: 's1' }), saved('s1', MIN, { status: 'matched', pairedId: 'n-1', upiRef: R1 })],
        signals: [signal('e-1', 2 * MIN, { payeeUpiId: 'uber@okaxis', upiRef: R1 })],
      },
      writes: ['pair e-1 ~ n-1', 'assign n-1 -> travel'],
    },
    {
      case: 'a pair in To review, the SMS older than its notification: the email links to the To review row',
      scan: {
        saved: [saved('s1', 0, { status: 'matched', pairedId: 'n-1', upiRef: R1 }), saved('n-1', MIN, { pairedId: 's1' })],
        signals: [signal('e-1', 2 * MIN, { upiRef: R1 })],
      },
      writes: ['pair e-1 ~ n-1'],
    },
    {
      case: 'a payment its email confirmed: the notification joins and keeps verification email',
      scan: { saved: [saved('e-1', MIN, { status: 'matched', entryId: 'pay', upiRef: R1 })], entries: [confirmed('pay', { verification: 'email', upiRef: R1, smsId: 'e-1' })], signals: [signal('n-1', 90_000)] },
      writes: ['pair n-1 ~ e-1 -> pay email'], attached: ['pay'], filled: { verification: 'email' },
    },
    {
      case: 'one to one across scans: two pairs in To review, no references, then two emails: each pair takes one, oldest first',
      scan: {
        saved: [
          saved('n-1', 0, { pairedId: 's1' }), saved('s1', 30_000, { status: 'matched', pairedId: 'n-1' }),
          saved('n-2', MIN, { pairedId: 's2' }), saved('s2', 90_000, { status: 'matched', pairedId: 'n-2' }),
        ],
        signals: [signal('e-1', 2 * MIN), signal('e-2', 3 * MIN)],
      },
      writes: ['pair e-1 ~ n-1', 'pair e-2 ~ n-2'],
    },
    {
      case: 'the email names another payee UPI ID than the notification paired with an SMS: another payment',
      scan: {
        saved: [saved('n-1', 0, { ...swiggy, status: 'assigned', entryId: 'added', pairedId: 's1', payeeUpiId: 'swiggy@icici' }), saved('s1', MIN, { ...swiggy, status: 'matched', entryId: 'added', pairedId: 'n-1' })],
        entries: [PAIRED_ENTRY],
        signals: [signal('e-1', 2 * MIN, { ...swiggy, payeeUpiId: 'zomato@hdfc' })],
      },
      writes: ['save e-1 unassigned', 'assign e-1 -> food'],
    },
    {
      case: 'a held pair takes its email: the email joins, nothing is placed or put in To review',
      scan: { saved: [saved('n-1', 0, { status: 'held', pairedId: 's1' }), saved('s1', MIN, { status: 'held', pairedId: 'n-1', bankId: 'hdfc', accountLast4: '9999' })], signals: [signal('e-1', 2 * MIN)] },
      writes: ['pair e-1 ~ n-1'],
    },
    {
      case: 'an email from an undecided account joins a pair in To review: the To review row is held',
      scan: {
        picked: true, accounts: [{ bankId: 'hdfc', last4: '9999', state: 'undecided', firstSeenAt: at(-60 * MIN) }],
        saved: [saved('n-1', 0, { pairedId: 's1' }), saved('s1', MIN, { status: 'matched', pairedId: 'n-1' })],
        signals: [signal('e-1', 2 * MIN, { bankId: 'hdfc', accountLast4: '9999' })],
      },
      writes: ['pair e-1 ~ n-1 held (partner held)'],
    },
  ])('$case', ({ scan, writes, attached = [], confirmed: confirmedIds = [], upgraded = [], filled }) => {
    const { writes: got, summary } = run(input(scan));
    expect(got).toEqual(writes);
    expect(ids(summary.attached)).toEqual(attached);
    expect(ids(summary.confirmed)).toEqual(confirmedIds);
    expect(ids(summary.upgraded)).toEqual(upgraded);
    if (filled) expect(summary.attached[summary.attached.length - 1]).toMatchObject(filled);
  });
});

// Ticket 11 review: a mailbox's first sync reads a month of emails against a month of saved
// signals. Finding each email's partner must not walk every saved signal's links.
describe('planScan: speed of the duplicate rule', () => {
  it.each<{ case: string; payments: number; budgetMs: number; pairs: number }>([
    // The cubic version took about 6 s here; 3 s leaves room for a slow CI machine.
    { case: '400 notification and SMS pairs saved, 400 fresh emails: every email joins its pair within 3 seconds', payments: 400, budgetMs: 3000, pairs: 400 },
  ])('$case', ({ payments, budgetMs, pairs }) => {
    const amount = (i: number) => 1000 + (i % 7);
    const saved_ = Array.from({ length: payments }, (_, i) => [
      saved(`s${i}`, i * MIN, { amount: amount(i), payeeName: null, status: 'assigned', entryId: `x${i}`, pairedId: `n-${i}` }),
      saved(`n-${i}`, i * MIN + 1_000, { amount: amount(i), payeeName: null, status: 'matched', entryId: `x${i}`, pairedId: `s${i}` }),
    ]).flat();
    const signals = Array.from({ length: payments }, (_, i) => signal(`e-${i}`, i * MIN + 2_000, { amount: amount(i), payeeName: null }));
    const started = performance.now();
    const { writes } = run(input({ now: at(payments * MIN), saved: saved_, signals }));
    expect({ fast: performance.now() - started < budgetMs, pairs: writes.filter((w) => w.startsWith('pair ')).length }).toEqual({ fast: true, pairs });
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
      step = plan.next(forced ?? (write.kind === 'assign' ? { kind: 'assigned', entry: assignedEntry(write) } : { kind: 'saved' }));
    }
    expect(got).toEqual(links);
  });
});

// SPEC.md section 5, payments made outside bapp: 1 a card choice, 2 brand, 3 To review. Nothing is learned.
describe('planScan: payments made outside bapp', () => {
  it.each<{ case: string; scan: Partial<ScanInput>; outcomes?: Record<string, WriteOutcome>; writes: string[]; added?: string[]; unassigned?: string[]; skipped?: string[]; duplicates?: number }>([
    {
      case: 'step 1: your card choice adds it',
      scan: { choices: [choice('c1', 0, 'travel')], signals: [signal('s1', 30_000)] },
      writes: ['save s1 unassigned', 'assign s1 -> travel', 'drop c1'], added: ['e-s1'],
    },
    {
      case: 'step 1: a choice the card made by brand adds it',
      scan: { choices: [choice('c1', 0, 'travel', { by: 'auto' })], signals: [signal('s1', 30_000)] },
      writes: ['save s1 unassigned', 'assign s1 -> travel', 'drop c1'], added: ['e-s1'],
    },
    {
      case: 'step 1: Not a spend saves it as ignored',
      scan: { choices: [choice('c1', 0, null)], signals: [signal('s1', 30_000)] },
      writes: ['save s1 ignored', 'drop c1'], skipped: ['s1'],
    },
    {
      case: 'step 1: a choice for an archived wallet falls back to the brand',
      scan: { wallets: [...WALLETS, wallet('old', { archivedAt: at(-MIN) })], choices: [choice('c1', 0, 'old')], signals: [signal('s1', 30_000, { payeeUpiId: 'UBER@okaxis' })] },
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
      writes: ['save s1 unassigned', 'assign s1 -> travel', 'save s2 unassigned', 'drop c1'], added: ['e-s1'], unassigned: ['s2'],
    },
    {
      case: 'step 2: brand by payee UPI ID',
      scan: { signals: [signal('s1', 0, { payeeUpiId: 'uber@okaxis' })] },
      writes: ['save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'],
    },
    {
      case: 'step 2: brand',
      scan: { signals: [signal('n-1', 0, { payeeName: 'Swiggy' })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> food'], added: ['e-n-1'],
    },
    {
      case: 'step 2: a payee you picked earlier in the same scan is not remembered: its next payment goes to To review',
      scan: { choices: [choice('c1', 0, 'travel')], signals: [signal('s1', 0, { payeeUpiId: 'chai@ybl' }), signal('s2', 5 * MIN, { amount: 5000, payeeUpiId: 'chai@ybl' })] },
      writes: ['save s1 unassigned', 'assign s1 -> travel', 'save s2 unassigned', 'drop c1'], added: ['e-s1'], unassigned: ['s2'],
    },
    {
      case: 'step 2: a payee you placed in an earlier scan is not remembered either',
      scan: { saved: [saved('s0', -60 * MIN, { payeeUpiId: 'chai@ybl', status: 'assigned', entryId: 'e-s0' })], signals: [signal('s1', 0, { payeeUpiId: 'chai@ybl' })] },
      writes: ['save s1 unassigned'], unassigned: ['s1'],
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
      // SPEC.md section 12: the HDFC email of a Pay payment, sent 40 minutes later, is past the match window.
      case: 'rule 4: a confirmed Pay flow payment of the same amount keeps its late bank email out of brand',
      scan: { now: at(45 * MIN), confirmed: [confirmed('pay', { verification: 'notification' })], signals: [signal('e-1', 40 * MIN, { payeeName: 'Swiggy' })] },
      writes: ['save e-1 unassigned'], unassigned: ['e-1'],
    },
    {
      case: 'rule 4: a confirmed Pay flow payment of another amount does not hold back brand',
      scan: { now: at(45 * MIN), confirmed: [confirmed('pay', { amount: 50000, verification: 'notification' })], signals: [signal('e-1', 40 * MIN, { payeeName: 'Swiggy' })] },
      writes: ['save e-1 unassigned', 'assign e-1 -> food'], added: ['e-e-1'],
    },
    {
      case: 'rule 4: a confirmed expense added by hand does not hold back brand',
      scan: { now: at(45 * MIN), confirmed: [manual('hand', { amount: 20000 })], signals: [signal('e-1', 40 * MIN, { payeeName: 'Swiggy' })] },
      writes: ['save e-1 unassigned', 'assign e-1 -> food'], added: ['e-e-1'],
    },
    {
      // The SMS and the late HDFC email read in one scan: the payment the SMS confirms is a Pay flow payment from then on.
      case: 'rule 4: a pending payment this read confirms still keeps its late bank email of the same amount out of brand',
      scan: { now: at(45 * MIN), pending: [debit('pay')], signals: [signal('s1', MIN, { payeeUpiId: 'tea@okaxis' }), signal('e-1', 40 * MIN, { payeeName: 'Swiggy' })] },
      writes: ['match s1 -> pay confirmed sms', 'save e-1 unassigned'], unassigned: ['e-1'],
    },
    {
      case: 'a card choice is used up by a pending payment the signal confirms',
      scan: { pending: [debit('pay')], choices: [choice('c1', MIN, 'travel')], signals: [signal('s1', MIN)] },
      writes: ['match s1 -> pay confirmed sms', 'drop c1'],
    },
    {
      case: 'section 12: a choice made after its signal went to To review applies at the next scan',
      scan: { waiting: [saved('w1', 0)], choices: [choice('c1', 0, 'travel')] },
      writes: ['assign w1 -> travel', 'drop c1'], added: ['e-w1'],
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
  /** An HDFC SMS naming account `last4` (null: names none), ₹200 to uber@okaxis (a travel brand). */
  const hdfc = (id: string, ms: number, last4: string | null, over: Partial<ReadSignal> = {}) => signal(id, ms, { bankId: 'hdfc', accountLast4: last4, payeeUpiId: 'uber@okaxis', ...over });

  it.each<{ case: string; scan: Partial<ScanInput>; writes: string[]; added?: string[]; unassigned?: string[]; held?: string[]; dropped?: string[]; confirmed?: string[] }>([
    {
      case: 'tracked account: placed by brand',
      scan: { picked: true, accounts: [MINE, PARENT], signals: [hdfc('s1', 0, '1234')] },
      writes: ['save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'],
    },
    {
      case: 'tracked account: confirms a pending payment',
      scan: { picked: true, accounts: [MINE], pending: [debit('pay', { merchantUpiId: 'uber@okaxis' })], signals: [hdfc('s1', MIN, '1234')] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'],
    },
    {
      case: 'ignored account: dropped, not placed by brand, not in To review',
      scan: { picked: true, accounts: [MINE, PARENT], signals: [hdfc('s1', 0, '5678')] },
      writes: ['save s1 ignored'], dropped: ['s1'],
    },
    {
      case: 'ignored account: does not confirm a pending payment',
      scan: { picked: true, accounts: [MINE, PARENT], pending: [debit('pay', { merchantUpiId: 'uber@okaxis' })], signals: [hdfc('s1', MIN, '5678')] },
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
      case: 'undecided account: held, not placed by brand',
      scan: { picked: true, accounts: [MINE, NEW], signals: [hdfc('s1', 0, '9999')] },
      writes: ['save s1 held'], held: ['s1'],
    },
    {
      case: 'account never seen, after the pick: noted and held',
      scan: { picked: true, accounts: [MINE], signals: [hdfc('s1', 0, '4444')] },
      writes: ['note hdfc:4444', 'save s1 held'], held: ['s1'],
    },
    {
      case: 'account never seen, before the pick: noted and counted',
      scan: { picked: false, accounts: [], signals: [hdfc('s1', 0, '4444')] },
      writes: ['note hdfc:4444', 'save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'],
    },
    {
      case: 'before the pick, an ignored account still counts',
      scan: { picked: false, accounts: [PARENT], signals: [hdfc('s1', 0, '5678')] },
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
      case: 'no account, one tracked at that bank: placed by brand',
      scan: { picked: true, accounts: [MINE, PARENT, NEW], signals: [hdfc('s1', 0, null)] },
      writes: ['save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'],
    },
    {
      case: 'no account, two tracked at that bank: To review even with a brand',
      scan: { picked: true, accounts: [MINE, SECOND], signals: [hdfc('s1', 0, null)] },
      writes: ['save s1 unassigned'], unassigned: ['s1'],
    },
    {
      case: 'no account, two tracked: a pending payment you started is still confirmed',
      scan: { picked: true, accounts: [MINE, SECOND], pending: [debit('pay', { merchantUpiId: 'uber@okaxis' })], signals: [hdfc('s1', MIN, null)] },
      writes: ['match s1 -> pay confirmed sms'], confirmed: ['pay'],
    },
    {
      case: 'no account, two tracked: your card choice still places it',
      scan: { picked: true, accounts: [MINE, SECOND], choices: [choice('c1', 0, 'travel')], signals: [hdfc('s1', 30_000, null)] },
      writes: ['save s1 unassigned', 'assign s1 -> travel', 'drop c1'], added: ['e-s1'],
    },
    {
      case: 'no bank (a UPI notification): counts after the pick',
      scan: { picked: true, accounts: [PARENT], signals: [signal('n-1', 0, { payeeUpiId: 'uber@okaxis' })] },
      writes: ['save n-1 unassigned', 'assign n-1 -> travel'], added: ['e-n-1'],
    },
    {
      case: 'a notification for a payment from an ignored account pairs with it and is not counted',
      scan: { picked: true, accounts: [PARENT], saved: [saved('s1', 0, { bankId: 'hdfc', accountLast4: '5678', payeeUpiId: 'uber@okaxis', status: 'ignored' })], signals: [signal('n-1', MIN, { payeeUpiId: 'uber@okaxis' })] },
      writes: ['pair n-1 ~ s1'],
    },
    {
      case: 'a notification read before an ignored account\'s SMS in one scan pairs with it and is not counted',
      scan: { picked: true, accounts: [PARENT], signals: [signal('n-1', 0, { payeeUpiId: 'uber@okaxis' }), hdfc('s1', 30_000, '5678')] },
      writes: ['save s1 ignored', 'pair n-1 ~ s1'], dropped: ['s1'],
    },
    {
      case: 'a notification read before an ignored account\'s SMS does not confirm a pending payment',
      scan: { picked: true, accounts: [PARENT], pending: [debit('pay', { merchantUpiId: 'uber@okaxis' })], signals: [signal('n-1', 30_000, { payeeUpiId: 'uber@okaxis' }), hdfc('s1', MIN, '5678')] },
      writes: ['save s1 ignored', 'pair n-1 ~ s1'], dropped: ['s1'], confirmed: [],
    },
    {
      case: 'a notification in To review from an earlier scan leaves To review with the ignored SMS it pairs with',
      scan: { picked: true, accounts: [PARENT], saved: [saved('n-1', 0, { source: 'notification', app: 'gpay', sender: 'GPay', payeeUpiId: 'uber@okaxis' })], signals: [hdfc('s1', 30_000, '5678')] },
      writes: ['pair s1 ~ n-1 ignored (partner ignored)'], dropped: ['s1'],
    },
    {
      case: 'a notification in To review is held with the undecided account\'s SMS it pairs with',
      scan: { picked: true, accounts: [NEW], saved: [saved('n-1', 0, { source: 'notification', app: 'gpay', sender: 'GPay', payeeUpiId: 'uber@okaxis' })], signals: [hdfc('s1', 30_000, '9999')] },
      writes: ['pair s1 ~ n-1 held (partner held)'], held: ['s1'],
    },
    {
      case: 'a notification already placed: the ignored SMS links to it and its entry stays',
      scan: { picked: true, accounts: [PARENT], saved: [saved('n-1', 0, { source: 'notification', app: 'gpay', sender: 'GPay', payeeUpiId: 'uber@okaxis', status: 'assigned', entryId: 'e-n-1' })], signals: [hdfc('s1', 30_000, '5678')] },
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
      scan: { picked: true, accounts: [MINE, PARENT], saved: [saved('e-1', 0, { source: 'email', sender: 'HDFC Bank', bankId: 'hdfc', accountLast4: '5678', status: 'ignored' })], signals: [hdfc('s1', 30_000, '1234')] },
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

// SPEC.md section 5, beta banks: a beta bank's email confirms a payment you started in bapp. It
// never puts an outside payment in a wallet by itself: that waits in To review.
describe('planScan: beta bank email', () => {
  /** A Canara email, ₹200 to uber@okaxis (a travel brand). */
  const canara = (id: string, ms: number, over: Partial<ReadSignal> = {}) => signal(id, ms, { sender: 'Canara Bank', bankId: 'canara', payeeUpiId: 'uber@okaxis', ...over });
  /** The same as a saved row. */
  const savedCanara = (id: string, ms: number, over: Partial<PaymentSignal> = {}) => saved(id, ms, { sender: 'Canara Bank', bankId: 'canara', payeeUpiId: 'uber@okaxis', ...over });
  const uberPay = debit('pay', { merchantUpiId: 'uber@okaxis' });
  const TRACKED: TrackedAccount = { bankId: 'canara', last4: '1234', state: 'tracked', firstSeenAt: at(-60 * MIN) };
  it.each<{ case: string; scan: Partial<ScanInput>; writes: string[]; added?: string[] }>([
    { case: 'a brand payee: To review, not its wallet', scan: { signals: [canara('e-1', 0)] }, writes: ['save e-1 unassigned'] },
    { case: 'a brand payee from a tracked account: still To review', scan: { picked: true, accounts: [TRACKED], signals: [canara('e-1', 0, { accountLast4: '1234' })] }, writes: ['save e-1 unassigned'] },
    { case: 'the same email from HDFC goes to its brand', scan: { signals: [canara('e-1', 0, { bankId: 'hdfc' })] }, writes: ['save e-1 unassigned', 'assign e-1 -> travel'], added: ['e-e-1'] },
    { case: 'a Canara SMS goes to its brand: only its emails are in beta', scan: { signals: [canara('s1', 0)] }, writes: ['save s1 unassigned', 'assign s1 -> travel'], added: ['e-s1'] },
    { case: 'confirms a pending payment', scan: { pending: [uberPay], signals: [canara('e-1', MIN)] }, writes: ['match e-1 -> pay confirmed email'] },
    { case: 'raises a payment confirmed by the 30-minute rule', scan: { confirmed: [{ ...uberPay, status: 'confirmed', verification: 'auto' }], signals: [canara('e-1', MIN)] }, writes: ['match e-1 -> pay email'] },
    { case: 'a card choice you made still counts', scan: { signals: [canara('e-1', 0)], choices: [choice('c1', 0, 'food')] }, writes: ['save e-1 unassigned', 'assign e-1 -> food', 'drop c1'], added: ['e-e-1'] },
    {
      case: 'its SMS comes later and names the brand: the SMS places the payment',
      scan: { saved: [savedCanara('e-1', 0)], signals: [canara('s1', MIN)] },
      writes: ['pair s1 ~ e-1', 'assign e-1 -> travel'], added: ['e-e-1'],
    },
    {
      case: 'its SMS comes later and names no payee: the email\'s payee does not place it',
      scan: { saved: [savedCanara('e-1', 0)], signals: [canara('s1', MIN, { payeeUpiId: null, payeeName: null })] },
      writes: ['pair s1 ~ e-1'],
    },
    {
      case: 'it joins an SMS waiting in To review: its payee does not place it',
      scan: { saved: [saved('s1', 0, { bankId: 'canara', payeeName: null })], signals: [canara('e-1', MIN)] },
      writes: ['pair e-1 ~ s1'],
    },
    {
      case: 'a third signal with no payee joins the two: the email\'s payee still does not place it',
      scan: { saved: [saved('s1', 0, { bankId: 'canara', payeeName: null, payeeUpiId: 'uber@okaxis', pairedId: 'e-1' }), savedCanara('e-1', MIN, { status: 'matched', pairedId: 's1' })], signals: [signal('n-1', 2 * MIN, { payeeName: null })] },
      writes: ['pair n-1 ~ s1'],
    },
    {
      case: 'a brand the card added by itself for another payment does not place it; that payment keeps the choice',
      scan: { signals: [canara('e-1', 0, { payeeUpiId: 'friend@okaxis' }), signal('s1', MIN, { bankId: 'hdfc', payeeUpiId: 'uber@okaxis' })], choices: [choice('c1', MIN, 'travel', { by: 'auto' })] },
      writes: ['save e-1 unassigned', 'save s1 unassigned', 'assign s1 -> travel', 'drop c1'], added: ['e-s1'],
    },
    {
      case: 'waiting in To review, it takes no brand choice the card made by itself',
      scan: { waiting: [savedCanara('e-1', 0)], choices: [choice('c1', 0, 'travel', { by: 'auto' })] },
      writes: [],
    },
    {
      case: 'its SMS opened the card, which added the brand: the SMS places the payment',
      scan: { signals: [canara('e-1', 0), canara('s1', MIN)], choices: [choice('c1', MIN, 'travel', { by: 'auto' })] },
      writes: ['save e-1 unassigned', 'pair s1 ~ e-1', 'assign e-1 -> travel', 'drop c1'], added: ['e-e-1'],
    },
    { case: 'it joins a payment already in a wallet', scan: { saved: [saved('s1', 0, { bankId: 'canara', payeeUpiId: 'uber@okaxis', status: 'assigned', entryId: 'x' })], entries: [confirmed('x', { source: 'sms', verification: 'sms', smsId: 's1' })], signals: [canara('e-1', MIN)] }, writes: ['pair e-1 ~ s1 -> x sms'] },
  ])('$case', ({ scan, writes, added = [] }) => {
    const { writes: got, summary } = run(input(scan));
    expect(got).toEqual(writes);
    expect(ids(summary.added)).toEqual(added);
  });

  it('Track on its account sends the held debit to To review, not its brand', () => {
    const held = savedCanara('e-1', 0, { accountLast4: '1234', status: 'held' });
    expect(release([held])).toEqual(['save e-1 unassigned']);
  });

  /** Track, with `held` as the rows it releases. */
  function release(held: PaymentSignal[]): string[] {
    const signals = held.map(({ status: _s, entryId: _e, pairedId: _p, ...read }): ReadSignal => read);
    const plan = planRelease(input({ picked: true, accounts: [TRACKED], saved: held, signals }));
    const writes: string[] = [];
    for (let step = plan.next(); !step.done; ) {
      writes.push(label(step.value));
      step = plan.next(step.value.kind === 'assign' ? { kind: 'assigned', entry: assignedEntry(step.value) } : { kind: 'saved' });
    }
    return writes;
  }

  // The email joined a held SMS (or a notification held with it) and filled in its missing payee.
  // Track must not read that payee as the SMS's own.
  const UBER = { payeeName: null, payeeUpiId: 'uber@okaxis', status: 'held' } as const;
  it.each<{ case: string; held: PaymentSignal[]; writes: string[] }>([
    {
      case: 'a held SMS whose payee came from the email: To review',
      held: [saved('s1', 0, { ...UBER, bankId: 'canara', accountLast4: '1234', pairedId: 'e-1' }), savedCanara('e-1', MIN, { ...UBER, pairedId: 's1' })],
      writes: ['save s1 unassigned', 'pair e-1 ~ s1'],
    },
    {
      case: 'a notification whose payee came from the email, held with the SMS: To review',
      held: [
        saved('n-1', 0, { ...UBER, pairedId: 'e-1' }),
        savedCanara('e-1', MIN, { ...UBER, pairedId: 'n-1' }),
        saved('s1', 2 * MIN, { bankId: 'canara', accountLast4: '1234', payeeName: null, status: 'held', pairedId: 'n-1' }),
      ],
      writes: ['save n-1 unassigned', 'pair e-1 ~ n-1', 'pair s1 ~ n-1'],
    },
    {
      case: 'a held SMS that names the brand itself: its wallet',
      held: [saved('s1', 0, { ...UBER, payeeName: 'UBER INDIA', bankId: 'canara', accountLast4: '1234', pairedId: 'e-1' }), savedCanara('e-1', MIN, { ...UBER, pairedId: 's1' })],
      writes: ['save s1 unassigned', 'assign s1 -> travel', 'pair e-1 ~ s1 -> e-s1 sms'],
    },
  ])('Track, $case', ({ held, writes }) => {
    expect(release(held)).toEqual(writes);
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
    {
      case: 'with a bank email, confirmed debits from 2 hours before the first (rule 4: a bank email can be sent late)',
      signals: [signal('s1', 5 * MIN), signal('e1', 0, { source: 'email' })],
      expected: { saved: { from: at(-10 * MIN), to: at(15 * MIN) }, confirmed: { from: at(-120 * MIN), to: at(6 * MIN) } },
    },
  ])('$case', ({ signals, expected }) => {
    expect(scanWindows(signals)).toEqual(expected);
  });
});
