import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { Entry, Wallet } from '@/types/ledger';
import type { CardChoice, InboxSms, MerchantMemory } from '@/types/payments';
import type { Settings } from '@/types/settings';
import type { MerchantNameMemory, NotificationSignal } from '@/types/signals';

import { fixedClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { NotPaymentNotificationError } from './sms-service';

const NOW = '2026-12-20T05:00:00.000Z';
const ONBOARDED = '2026-12-01T00:00:00.000Z';
const T0 = Date.parse('2026-12-20T04:31:00.000Z');
const MIN = 60_000;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const R1 = '600000000001';
const R2 = '600000000002';

const wallet = (id: string, over: Partial<Wallet> = {}): Wallet => ({
  id, name: id, icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 100000, unusedMoney: 'expire',
  period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null, ...over,
});
const WALLETS = [
  wallet('food', { name: 'Food', categoryTag: 'food', sortOrder: 0 }),
  wallet('travel', { name: 'Travel', categoryTag: 'travel', sortOrder: 1 }),
  wallet('other', { name: 'Other', isSystem: true, monthlyAmount: 0, sortOrder: 9 }),
];

/** A GPay notification as the listener parsed it, `ms` after T0. ₹120 to Swiggy by default (brand: Food). */
function notif(id: string, ms: number, over: Partial<NotificationSignal> = {}): NotificationSignal {
  return { id, app: 'gpay', postedAt: at(ms), amount: 12000, payeeUpiId: null, payeeName: 'Swiggy', upiRef: null, ...over };
}

/** An HDFC debit SMS `ms` after T0. `upi` gives the VPA format; without it the "Sent ... To NAME" format. */
function sms(id: string, ms: number, over: { rupees?: string; upi?: string; name?: string; ref?: string } = {}): InboxSms {
  const { rupees = '120.00', upi, name = 'SWIGGY', ref = R1 } = over;
  const body = upi
    ? `Rs.${rupees} debited from a/c **1234 on 20-12-26 to VPA ${upi}(UPI Ref No ${ref}). Not you? Call 18002586161`
    : `Sent Rs.${rupees}\nFrom HDFC Bank A/C *1234\nTo ${name}\nOn 20/12/26\nRef ${ref}\nNot You? SMS BLOCK UPI to 7308080808`;
  return { id, sender: 'AX-HDFCBK', body, receivedAt: at(ms) };
}

function choice(id: string, ms: number, walletId: string | null, over: Partial<CardChoice> = {}): CardChoice {
  return { id, amount: 12000, upiRef: null, payeeUpiId: null, receivedAt: at(ms), walletId, by: 'user', decidedAt: at(ms + 5_000), ...over };
}

const debit = (id: string, over: Partial<Entry>): Entry => ({
  id, walletId: 'food', kind: 'debit', status: 'pending', amount: 12000, periodKey: '2026-12', occurredAt: at(-MIN), resolvedAt: null,
  source: 'qr', verification: null, merchantUpiId: 'tea@okaxis', merchantName: 'Tea', merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false, ...over,
});

/** What one scan step delivers before it runs. */
type Step = { notifications?: NotificationSignal[]; inbox?: InboxSms[]; choices?: CardChoice[] };

type Setup = {
  settings?: Partial<Settings>;
  access?: PermissionState;
  memory?: MerchantMemory[];
  names?: MerchantNameMemory[];
  entries?: Entry[];
  steps: Step[];
};

async function run(s: Setup) {
  const smsInbox = new MemorySmsInboxRepository('granted', 'ready');
  const paymentNotifications = new MemoryPaymentNotificationsRepository(s.access ?? 'granted');
  const repos = { ...memoryRepositories(), smsInbox, paymentNotifications };
  const services = createServices(repos, { clock: fixedClock(NOW), ids: sequentialIds() });
  const settings: Partial<Settings> = { smsEnabled: true, notificationsEnabled: true, onboardedAt: ONBOARDED, upiApps: ['gpay', 'phonepe'], ...s.settings };
  for (const [key, value] of Object.entries(settings)) await repos.settings.set(key as keyof Settings, value as never, NOW);
  for (const w of WALLETS) await repos.wallets.insert(w, NOW);
  for (const m of s.memory ?? []) await repos.merchants.upsert(m, NOW);
  for (const m of s.names ?? []) await repos.merchants.upsertName(m, NOW);
  for (const e of s.entries ?? []) await repos.entries.insert(e, NOW);
  const results = [];
  for (const step of s.steps) {
    for (const n of step.notifications ?? []) paymentNotifications.simulate(n, null);
    for (const m of step.inbox ?? []) smsInbox.simulate(m);
    for (const c of step.choices ?? []) smsInbox.addCardChoice(c);
    // Every scan re-reads from the start, as the 2-minute overlap would for a late signal.
    await repos.settings.set('lastSmsScanAt', null, NOW);
    results.push(await services.sms.scanAndMatch());
  }
  return { repos, services, results, smsInbox, paymentNotifications };
}

type EntryOutcome = { walletId: string; amount: number; source: string; status: string; verification: string | null; upiRef: string | null };

async function outcome(repos: Awaited<ReturnType<typeof run>>['repos'], ids: string[]) {
  const page = await repos.entries.list({ direction: 'out', limit: 50 });
  const entries: EntryOutcome[] = page.items
    .filter((e) => e.kind === 'debit')
    .sort((a, b) => (a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : 0))
    .map((e) => ({ walletId: e.walletId, amount: e.amount, source: e.source, status: e.status, verification: e.verification, upiRef: e.upiRef }));
  const signals: Record<string, string> = {};
  for (const id of ids) signals[id] = (await repos.bankSms.get(id))?.status ?? 'none';
  return { entries, signals };
}

const e = (walletId: string, source: string, verification: string, upiRef: string | null = null, over: Partial<EntryOutcome> = {}): EntryOutcome => ({
  walletId, amount: 12000, source, status: 'confirmed', verification, upiRef, ...over,
});

// .scratch/payment-signals/spec.md, duplicate rule: one payment, one entry. Every row of the
// spec's table, plus the scan pipeline rules around it.
describe('SmsService.scanAndMatch duplicate rule', () => {
  it.each<{ case: string; setup: Setup; expected: { entries: EntryOutcome[]; signals: Record<string, string> } }>([
    {
      case: 'notification, then SMS 4 minutes later with a reference: one entry, SMS adds the reference, verification sms',
      setup: { steps: [{ notifications: [notif('n-1', 0)] }, { inbox: [sms('s1', 4 * MIN)] }] },
      expected: { entries: [e('food', 'notification', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'matched' } },
    },
    {
      case: 'the same two signals read in one scan',
      setup: { steps: [{ notifications: [notif('n-1', 0)], inbox: [sms('s1', 4 * MIN)] }] },
      expected: { entries: [e('food', 'notification', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'matched' } },
    },
    {
      case: 'SMS, then notification 30 seconds later: one entry from the SMS',
      setup: { steps: [{ inbox: [sms('s1', 0)], notifications: [notif('n-1', 30_000)] }] },
      expected: { entries: [e('food', 'sms', 'sms', R1)], signals: { s1: 'assigned', 'n-1': 'matched' } },
    },
    {
      case: 'both arrive while bapp is closed, 20 seconds apart: the card choice for the first applies, the second attaches',
      setup: { steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' })], inbox: [sms('s1', 20_000, { name: 'SHARMA TEA' })], choices: [choice('c1', 0, 'travel')] }] },
      expected: { entries: [e('travel', 'notification', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'matched' } },
    },
    {
      case: 'card shown for the notification, you pick Food, SMS 6 minutes later: one Food entry, verification sms',
      setup: {
        steps: [
          { notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' })], choices: [choice('c1', 0, 'food')] },
          { inbox: [sms('s1', 6 * MIN, { name: 'SHARMA TEA' })] },
        ],
      },
      expected: { entries: [e('food', 'notification', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'matched' } },
    },
    {
      case: 'two ₹20 notifications 1 minute apart, then two ₹20 SMS: two entries, each SMS pairs with one',
      setup: {
        steps: [
          {
            notifications: [notif('n-1', 0, { amount: 2000 }), notif('n-2', MIN, { amount: 2000 })],
            inbox: [sms('s1', 3 * MIN, { rupees: '20.00', ref: R1 }), sms('s2', 4 * MIN, { rupees: '20.00', ref: R2 })],
          },
        ],
      },
      expected: {
        entries: [e('food', 'notification', 'sms', R1, { amount: 2000 }), e('food', 'notification', 'sms', R2, { amount: 2000 })],
        signals: { 'n-1': 'assigned', 'n-2': 'assigned', s1: 'matched', s2: 'matched' },
      },
    },
    {
      case: 'two ₹20 payments, notification for only the first, SMS for both: two entries',
      setup: { steps: [{ notifications: [notif('n-1', 0, { amount: 2000 })], inbox: [sms('s1', 2 * MIN, { rupees: '20.00', ref: R1 }), sms('s2', 3 * MIN, { rupees: '20.00', ref: R2 })] }] },
      expected: {
        entries: [e('food', 'notification', 'sms', R1, { amount: 2000 }), e('food', 'sms', 'sms', R2, { amount: 2000 })],
        signals: { 'n-1': 'assigned', s1: 'matched', s2: 'assigned' },
      },
    },
    {
      case: 'same amount, both have references, references differ: two payments',
      setup: { steps: [{ notifications: [notif('n-1', 0, { upiRef: R1 })], inbox: [sms('s1', MIN, { ref: R2 })] }] },
      expected: { entries: [e('food', 'notification', 'notification', R1), e('food', 'sms', 'sms', R2)], signals: { 'n-1': 'assigned', s1: 'assigned' } },
    },
    {
      case: 'same amount within 10 minutes, payee UPI IDs differ: two payments',
      setup: { steps: [{ notifications: [notif('n-1', 0, { payeeUpiId: 'swiggy@icici' })], inbox: [sms('s1', 2 * MIN, { upi: 'zomato@hdfcbank' })] }] },
      expected: { entries: [e('food', 'notification', 'notification'), e('food', 'sms', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'assigned' } },
    },
    {
      case: 'SMS 25 minutes after the notification, no reference on the notification: two payments (accepted risk)',
      setup: { steps: [{ notifications: [notif('n-1', 0)] }, { inbox: [sms('s1', 25 * MIN)] }] },
      expected: { entries: [e('food', 'notification', 'notification'), e('food', 'sms', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'assigned' } },
    },
    {
      case: 'notification for a payment started in bapp confirms it, then the SMS upgrades it to sms',
      setup: { entries: [debit('pay', {})], steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Tea' })] }, { inbox: [sms('s1', 3 * MIN, { upi: 'tea@okaxis' })] }] },
      expected: { entries: [e('food', 'qr', 'sms', R1)], signals: { 'n-1': 'matched', s1: 'matched' } },
    },
    {
      case: 'a notification alone confirms a bapp payment with verification notification',
      setup: { entries: [debit('pay', {})], steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Tea' })] }] },
      expected: { entries: [e('food', 'qr', 'notification')], signals: { 'n-1': 'matched' } },
    },
    {
      case: 'the SMS 15 minutes after a notification-confirmed bapp payment still upgrades it, not a second entry',
      setup: { entries: [debit('pay', {})], steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Tea' })] }, { inbox: [sms('s1', 15 * MIN, { upi: 'tea@okaxis' })] }] },
      expected: { entries: [e('food', 'qr', 'sms', R1)], signals: { 'n-1': 'matched', s1: 'matched' } },
    },
    {
      case: 'quick add ₹40, then notification ₹40 3 minutes later: one entry',
      setup: {
        entries: [debit('quick', { walletId: 'travel', amount: 4000, status: 'confirmed', source: 'manual', verification: 'manual', merchantUpiId: null, merchantName: null, occurredAt: at(0), resolvedAt: at(0) })],
        steps: [{ notifications: [notif('n-1', 3 * MIN, { amount: 4000, payeeName: 'Auto Stand' })] }],
      },
      expected: { entries: [e('travel', 'manual', 'notification', null, { amount: 4000 })], signals: { 'n-1': 'matched' } },
    },
    {
      case: 'quick add, its notification, then its SMS: still one entry, verification sms',
      setup: {
        entries: [debit('quick', { walletId: 'travel', amount: 4000, status: 'confirmed', source: 'manual', verification: 'manual', merchantUpiId: null, merchantName: null, occurredAt: at(0), resolvedAt: at(0) })],
        steps: [{ notifications: [notif('n-1', 3 * MIN, { amount: 4000, payeeName: 'Auto Stand' })], inbox: [sms('s1', 5 * MIN, { rupees: '40.00', name: 'AUTO STAND' })] }],
      },
      expected: { entries: [e('travel', 'manual', 'sms', R1, { amount: 4000 })], signals: { 'n-1': 'matched', s1: 'matched' } },
    },
    {
      case: 'notification and SMS exactly 10 minutes apart, no reference on the notification: one entry (window inclusive)',
      setup: { steps: [{ notifications: [notif('n-1', 0)], inbox: [sms('s1', 10 * MIN)] }] },
      expected: { entries: [e('food', 'notification', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'matched' } },
    },
    {
      case: 'notification and SMS 10 minutes and 1 ms apart, no reference on the notification: two payments',
      setup: { steps: [{ notifications: [notif('n-1', 0)], inbox: [sms('s1', 10 * MIN + 1)] }] },
      expected: { entries: [e('food', 'notification', 'notification'), e('food', 'sms', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'assigned' } },
    },
    {
      case: 'a notification confirms a bapp payment and its SMS 15 minutes later in the same scan raises it: no second entry for a known merchant',
      setup: {
        memory: [{ upiId: 'tea@okaxis', walletId: 'travel', lastName: 'Tea' }],
        entries: [debit('pay', {})],
        steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Tea' })], inbox: [sms('s1', 15 * MIN, { upi: 'tea@okaxis' })] }],
      },
      expected: { entries: [e('food', 'qr', 'sms', R1)], signals: { 'n-1': 'matched', s1: 'matched' } },
    },
    {
      case: 'a bapp payment confirmed by its SMS, then its notification: verification stays sms',
      setup: { entries: [debit('pay', {})], steps: [{ inbox: [sms('s1', 0, { upi: 'tea@okaxis' })] }, { notifications: [notif('n-1', MIN, { payeeName: 'Tea' })] }] },
      expected: { entries: [e('food', 'qr', 'sms', R1)], signals: { s1: 'matched', 'n-1': 'matched' } },
    },
    {
      case: 'quick add ₹40, then two ₹40 notifications: only the first attaches',
      setup: {
        entries: [debit('quick', { walletId: 'travel', amount: 4000, status: 'confirmed', source: 'manual', verification: 'manual', merchantUpiId: null, merchantName: null, occurredAt: at(0), resolvedAt: at(0) })],
        steps: [{ notifications: [notif('n-1', 3 * MIN, { amount: 4000, payeeName: 'Auto Stand' }), notif('n-2', 5 * MIN, { amount: 4000, payeeName: 'Auto Stand' })] }],
      },
      expected: { entries: [e('travel', 'manual', 'notification', null, { amount: 4000 })], signals: { 'n-1': 'matched', 'n-2': 'unassigned' } },
    },
    {
      case: 'quick add ₹40, then a ₹40 notification 10 minutes and 1 ms later: not attached',
      setup: {
        entries: [debit('quick', { walletId: 'travel', amount: 4000, status: 'confirmed', source: 'manual', verification: 'manual', merchantUpiId: null, merchantName: null, occurredAt: at(0), resolvedAt: at(0) })],
        steps: [{ notifications: [notif('n-1', 10 * MIN + 1, { amount: 4000, payeeName: 'Auto Stand' })] }],
      },
      expected: { entries: [e('travel', 'manual', 'manual', null, { amount: 4000 })], signals: { 'n-1': 'unassigned' } },
    },
    {
      case: 'quick add ₹40 to one UPI ID, then a ₹40 notification to another: not attached',
      setup: {
        entries: [debit('quick', { walletId: 'travel', amount: 4000, status: 'confirmed', source: 'manual', verification: 'manual', merchantUpiId: 'auto@ybl', merchantName: null, occurredAt: at(0), resolvedAt: at(0) })],
        steps: [{ notifications: [notif('n-1', 3 * MIN, { amount: 4000, payeeName: 'Auto Stand', payeeUpiId: 'stand@ybl' })] }],
      },
      expected: { entries: [e('travel', 'manual', 'manual', null, { amount: 4000 })], signals: { 'n-1': 'unassigned' } },
    },
    {
      // Rule 4 and the card choice rule: an SMS pairing with a signal that is already placed must not
      // use up the card choice made for the next payment of the same amount.
      case: 'two ₹120 payments 1 minute apart, the second still in To review: its later card choice is not used up by the first SMS',
      setup: {
        steps: [
          { notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' }), notif('n-2', MIN, { payeeName: 'Bhola Chai' })], choices: [choice('c1', 0, 'food')] },
          { choices: [choice('c2', MIN, 'travel')], inbox: [sms('s1', 90_000, { name: 'SHARMA TEA', ref: R1 }), sms('s2', 2 * MIN, { name: 'BHOLA CHAI', ref: R2 })] },
        ],
      },
      expected: {
        entries: [e('food', 'notification', 'sms', R1), e('travel', 'notification', 'sms', R2)],
        signals: { 'n-1': 'assigned', 'n-2': 'assigned', s1: 'matched', s2: 'matched' },
      },
    },
    {
      // SPEC.md section 5: a card choice comes before memory, and section 12: a choice made after
      // its signal was saved for To review still applies. The pair's SMS brings a remembered UPI ID.
      case: 'notification in To review, your card choice for it, and its SMS with a remembered UPI ID: the choice wins',
      setup: {
        memory: [{ upiId: 'tea@okaxis', walletId: 'travel', lastName: 'Tea' }],
        steps: [
          { notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' })] },
          { choices: [choice('c1', 0, 'food')], inbox: [sms('s1', 3 * MIN, { upi: 'tea@okaxis' })] },
        ],
      },
      expected: { entries: [e('food', 'notification', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'matched' } },
    },
    {
      case: 'the same notification and SMS read twice: skipped by signal id and reference',
      setup: { steps: [{ notifications: [notif('n-1', 0)], inbox: [sms('s1', MIN)] }, {}] },
      expected: { entries: [e('food', 'notification', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'matched' } },
    },
    {
      case: 'a second SMS with a used reference is a duplicate, even with another id',
      setup: { steps: [{ notifications: [notif('n-1', 0)], inbox: [sms('s1', MIN), sms('s9', 2 * MIN)] }] },
      expected: { entries: [e('food', 'notification', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'matched', s9: 'none' } },
    },
  ])('$case', async ({ setup, expected }) => {
    const { repos } = await run(setup);
    expect(await outcome(repos, Object.keys(expected.signals))).toEqual(expected);
  });

  // Duplicate rule: a signal that joins an entry fills its missing payee UPI ID.
  it.each<{ case: string; quickUpi: string | null; smsUpi: string; expected: string | null }>([
    { case: 'a quick-add entry with no UPI ID takes the SMS one', quickUpi: null, smsUpi: 'auto@ybl', expected: 'auto@ybl' },
    { case: 'a quick-add entry keeps its own UPI ID', quickUpi: 'AUTO@ybl', smsUpi: 'auto@ybl', expected: 'AUTO@ybl' },
  ])('$case', async ({ quickUpi, smsUpi, expected }) => {
    const { repos } = await run({
      entries: [debit('quick', { walletId: 'travel', amount: 4000, status: 'confirmed', source: 'manual', verification: 'manual', merchantUpiId: quickUpi, merchantName: null, occurredAt: at(0), resolvedAt: at(0) })],
      steps: [{ inbox: [sms('s1', 3 * MIN, { rupees: '40.00', upi: smsUpi })] }],
    });
    expect(await repos.entries.get('quick')).toMatchObject({ merchantUpiId: expected, verification: 'sms', upiRef: R1, smsId: 's1' });
  });

  it('counts the second read as duplicates', async () => {
    const { results } = await run({ steps: [{ notifications: [notif('n-1', 0)], inbox: [sms('s1', MIN)] }, {}] });
    expect(results[1].duplicates).toBe(2);
    expect(results[0].attached.map((x) => x.verification)).toEqual(['sms']);
  });
});

// .scratch/payment-signals/spec.md, scan pipeline: notifications go through the same steps as SMS.
describe('SmsService.scanAndMatch notifications', () => {
  it.each<{ case: string; setup: Setup; expected: { entries: EntryOutcome[]; signals: Record<string, string> } }>([
    {
      case: 'story 12: a notification near a pending bapp payment of another amount goes to To review',
      setup: { entries: [debit('pay', { amount: 20000, occurredAt: at(MIN) })], steps: [{ notifications: [notif('n-1', 2 * MIN)] }] },
      expected: { entries: [e('food', 'qr', 'none', null, { amount: 20000, status: 'pending', verification: null })], signals: { 'n-1': 'unassigned' } },
    },
    {
      case: 'a notification bapp cannot place goes to To review',
      setup: { steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' })] }] },
      expected: { entries: [], signals: { 'n-1': 'unassigned' } },
    },
    {
      case: 'name memory places a notification with no UPI ID',
      setup: { names: [{ nameKey: 'sharma tea stall', walletId: 'travel', lastName: 'Sharma Tea Stall' }], steps: [{ notifications: [notif('n-1', 0, { payeeName: 'SHARMA TEA STALL' })] }] },
      expected: { entries: [e('travel', 'notification', 'notification')], signals: { 'n-1': 'assigned' } },
    },
    {
      case: 'UPI memory places a notification that has the UPI ID',
      setup: { memory: [{ upiId: 'tea@okaxis', walletId: 'travel', lastName: 'Tea' }], steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Tea', payeeUpiId: 'tea@okaxis' })] }] },
      expected: { entries: [e('travel', 'notification', 'notification')], signals: { 'n-1': 'assigned' } },
    },
    {
      case: 'notification in To review, then an SMS with a remembered UPI ID: the pair is added there with sms verification',
      setup: {
        memory: [{ upiId: 'tea@okaxis', walletId: 'travel', lastName: 'Tea' }],
        steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' })] }, { inbox: [sms('s1', 2 * MIN, { upi: 'tea@okaxis' })] }],
      },
      expected: { entries: [e('travel', 'notification', 'sms', R1)], signals: { 'n-1': 'assigned', s1: 'matched' } },
    },
    {
      case: 'notification in To review, then an unknown SMS: one To review row',
      setup: { steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' })] }, { inbox: [sms('s1', 2 * MIN, { name: 'SHARMA TEA' })] }] },
      expected: { entries: [], signals: { 'n-1': 'unassigned', s1: 'matched' } },
    },
    {
      case: 'Skip on the card for a notification, then its SMS: nothing added',
      setup: { steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' })], choices: [choice('c1', 0, null)] }, { inbox: [sms('s1', 3 * MIN, { name: 'SHARMA TEA' })] }] },
      expected: { entries: [], signals: { 'n-1': 'ignored', s1: 'matched' } },
    },
    {
      case: 'story 27: SMS off, notifications on: the notification is still read',
      setup: { settings: { smsEnabled: false }, steps: [{ notifications: [notif('n-1', 0)], inbox: [sms('s1', 5 * MIN, { ref: R2 })] }] },
      expected: { entries: [e('food', 'notification', 'notification')], signals: { 'n-1': 'assigned', s1: 'none' } },
    },
    {
      case: 'notifications off: none are read',
      setup: { settings: { notificationsEnabled: false }, steps: [{ notifications: [notif('n-1', 0)] }] },
      expected: { entries: [], signals: { 'n-1': 'none' } },
    },
    {
      case: 'notification access not granted: none are read',
      setup: { access: 'undetermined', steps: [{ notifications: [notif('n-1', 0)] }] },
      expected: { entries: [], signals: { 'n-1': 'none' } },
    },
  ])('$case', async ({ setup, expected }) => {
    const { repos } = await run(setup);
    expect(await outcome(repos, Object.keys(expected.signals))).toEqual(expected);
  });

  it('story 33: a card choice for a notification with no UPI ID is remembered by payee name', async () => {
    const { repos } = await run({ steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea Stall' })], choices: [choice('c1', 0, 'travel')] }] });
    await expect(repos.merchants.getByName('sharma tea stall')).resolves.toEqual({ nameKey: 'sharma tea stall', walletId: 'travel', lastName: 'Sharma Tea Stall' });
  });

  it('assigning a notification from To review after its SMS paired gives sms verification and the reference', async () => {
    const { services } = await run({ steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' })] }, { inbox: [sms('s1', 2 * MIN, { name: 'SHARMA TEA' })] }] });
    const entry = await services.sms.assign('n-1', 'food');
    expect(entry).toMatchObject({ source: 'notification', verification: 'sms', upiRef: R1, smsId: 'n-1' });
    await expect(services.sms.reviewCount()).resolves.toBe(0);
  });

  it.each<{ case: string; steps: Step[]; assign: string | null }>([
    { case: 'a pair assigned from To review', steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' })] }, { inbox: [sms('s1', 2 * MIN, { name: 'SHARMA TEA' })] }], assign: 'n-1' },
    {
      case: 'a pair placed at the scan by the card choice',
      steps: [{ notifications: [notif('n-1', 0, { payeeName: 'Sharma Tea' })] }, { inbox: [sms('s1', 2 * MIN, { name: 'SHARMA TEA' })], choices: [choice('c1', 2 * MIN, 'travel')] }],
      assign: null,
    },
  ])('duplicate rule, both signals of a payment point at its one entry: $case', async ({ steps, assign }) => {
    const { repos, services } = await run({ steps });
    if (assign) await services.sms.assign(assign, 'food');
    const [first, second] = [await repos.bankSms.get('n-1'), await repos.bankSms.get('s1')];
    expect(first?.entryId).not.toBeNull();
    expect(second?.entryId).toBe(first?.entryId);
  });

  it('a notification row stores the app and its name as the sender', async () => {
    const { repos } = await run({ steps: [{ notifications: [notif('n-1', 0, { app: 'phonepe', payeeName: 'Sharma Tea' })] }] });
    await expect(repos.bankSms.get('n-1')).resolves.toMatchObject({ source: 'notification', app: 'phonepe', sender: 'PhonePe' });
  });

  it('every scan tells the listener which apps to read', async () => {
    const { paymentNotifications } = await run({ settings: { upiApps: ['paytm'], notificationSamples: true }, steps: [{}] });
    expect(paymentNotifications.config).toEqual({ enabled: true, apps: ['paytm'], samples: true });
  });
});

// Story 29: the web "Simulate UPI notification" dev panel.
describe('SmsService.simulateNotification', () => {
  it.each<{ case: string; title: string; body: string; expected: EntryOutcome[] }>([
    { case: 'a payment notification is parsed, read and added by brand', title: '₹120 paid to Swiggy', body: '', expected: [{ walletId: 'food', amount: 12000, source: 'notification', status: 'confirmed', verification: 'notification', upiRef: null }] },
  ])('$case', async ({ title, body, expected }) => {
    const { repos, services } = await run({ settings: { notificationsEnabled: false }, steps: [] });
    await services.sms.simulateNotification({ app: 'gpay', title, body, postedAt: NOW });
    expect((await outcome(repos, [])).entries).toEqual(expected);
  });

  it('a notification that is not a payment is refused', async () => {
    const { services } = await run({ steps: [] });
    await expect(services.sms.simulateNotification({ app: 'gpay', title: '₹500 received from Ravi', body: '', postedAt: NOW })).rejects.toThrow(NotPaymentNotificationError);
  });

  it('then the bank SMS for the same payment attaches: one entry, verification sms', async () => {
    const { repos, services } = await run({ steps: [] });
    const first = await services.sms.simulateNotification(await services.sms.sampleNotification(null));
    await services.sms.simulateSmsFor(first.added[0].smsId!);
    const { entries } = await outcome(repos, []);
    expect(entries).toEqual([{ walletId: 'food', amount: 12000, source: 'notification', status: 'confirmed', verification: 'sms', upiRef: expect.stringMatching(/^\d{12}$/) }]);
  });

  it('a pending bapp payment gets a notification for its amount and payee', async () => {
    const { services } = await run({ entries: [debit('pay', { amount: 20000, merchantName: 'Sharma Tea Stall' })], steps: [] });
    await expect(services.sms.sampleNotification('pay')).resolves.toEqual({ app: 'gpay', title: '₹200 paid to Sharma Tea Stall', body: 'UPI transaction completed', postedAt: NOW });
  });
});

// Story 28: sample capture.
describe('SmsService notification samples', () => {
  it('turning samples off clears them and tells the listener', async () => {
    const { services, paymentNotifications } = await run({ settings: { notificationSamples: true }, steps: [] });
    await services.sms.simulateNotification({ app: 'gpay', title: '₹120 paid to Swiggy', body: 'Ref 612345678901', postedAt: NOW });
    await expect(services.sms.notificationSamples()).resolves.toEqual([{ app: 'gpay', postedAt: NOW, title: '₹### paid to Swiggy', body: 'Ref ############', parsed: true }]);
    await services.sms.setNotificationSamples(false);
    await expect(services.sms.notificationSamples()).resolves.toEqual([]);
    expect(paymentNotifications.config?.samples).toBe(false);
  });

  it('a skipped notification is kept as a sample but never read as a payment', async () => {
    const { services } = await run({ settings: { notificationSamples: true }, steps: [] });
    await expect(services.sms.simulateNotification({ app: 'gpay', title: '₹500 received from Ravi', body: '', postedAt: NOW })).rejects.toThrow(NotPaymentNotificationError);
    await services.sms.simulateNotification({ app: 'gpay', title: '₹120 paid to Sharma Tea', body: '', postedAt: NOW });
    await expect(services.sms.listUnassigned()).resolves.toMatchObject([{ amount: 12000 }]);
    await expect(services.sms.notificationSamples()).resolves.toMatchObject([{ parsed: true }, { parsed: false }]);
  });

  it('share writes the samples to a text file and opens the share sheet', async () => {
    const { services, repos } = await run({ settings: { notificationSamples: true }, steps: [] });
    await services.sms.simulateNotification({ app: 'phonepe', title: 'Payment Successful', body: 'Paid ₹40 to Auto', postedAt: NOW });
    const shared = await services.sms.shareNotificationSamples();
    expect(shared).toEqual({ count: 1, shared: expect.any(Boolean), fileName: 'bapp-notification-samples-2026-12-20.txt' });
    void repos;
  });
});
