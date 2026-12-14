import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import type { SmsInboxRepository } from '@/repositories/sms-inbox';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { Entry, Wallet } from '@/types/ledger';
import type { InboxSms } from '@/types/payments';
import type { Settings } from '@/types/settings';

import { fixedClock } from './clock';
import type { AppEvent } from './events';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { NotPaymentNotificationError, SmsSimulatorUnavailableError } from './signal-simulator';

const NOW = '2026-12-20T04:32:00.000Z';
const ONBOARDED = '2026-12-01T00:00:00.000Z';

function hold(id: string, over: Partial<Entry> = {}): Entry {
  return {
    id, walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12',
    occurredAt: '2026-12-20T04:30:00.000Z', resolvedAt: null, source: 'qr', verification: null,
    merchantUpiId: 'tea@okaxis', merchantName: 'Sharma Tea', merchantMcc: '5812', upiRef: null, smsId: null, note: null,
    overspend: false, ...over,
  };
}

function inbox(id: string): InboxSms {
  return { id, sender: 'AX-HDFCBK', receivedAt: '2026-12-20T04:31:00.000Z', body: 'Rs.200.00 debited from a/c **1234 on 20-12-26 to VPA tea@okaxis(UPI Ref No 612345678901). Not you? Call 18002586161' };
}

/** Food carries the food brand tag, so a Swiggy notification lands there. */
const WALLETS: Wallet[] = [
  { id: 'food', name: 'Food', icon: '*', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 100000, unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null },
];

async function setup(s: { permission?: PermissionState; settings?: Partial<Settings>; entries?: Entry[] } = {}) {
  const smsInbox = new MemorySmsInboxRepository(s.permission ?? 'granted');
  const paymentNotifications = new MemoryPaymentNotificationsRepository('granted');
  const repos = { ...memoryRepositories(), smsInbox, paymentNotifications };
  const services = createServices(repos, { clock: fixedClock(NOW), ids: sequentialIds() });
  const settings: Partial<Settings> = { smsEnabled: true, notificationsEnabled: true, onboardedAt: ONBOARDED, upiApps: ['gpay'], ...s.settings };
  for (const [key, value] of Object.entries(settings)) await repos.settings.set(key as keyof Settings, value as never, NOW);
  for (const w of WALLETS) await repos.wallets.insert(w, NOW);
  for (const e of s.entries ?? []) await repos.entries.insert(e, NOW);
  const events: AppEvent[] = [];
  services.events.subscribe((e) => events.push(e));
  return { repos, services, events };
}

async function debits(repos: Awaited<ReturnType<typeof setup>>['repos']) {
  const page = await repos.entries.list({ direction: 'out', limit: 50 });
  return page.items.map((e) => ({ walletId: e.walletId, amount: e.amount, source: e.source, status: e.status, verification: e.verification, upiRef: e.upiRef }));
}

// SPEC.md section 5, where it works: the web "Simulate bank SMS" panel feeds the matcher.
describe('SignalSimulatorService: bank SMS', () => {
  it.each<{ case: string; entry: Entry; expected: Partial<Entry> }>([
    { case: 'payment with a UPI ID is confirmed by its sample SMS', entry: hold('p1'), expected: { status: 'confirmed', verification: 'sms', smsId: 'sim-id-1' } },
    { case: 'payment without a UPI ID is confirmed by its sample SMS', entry: hold('p1', { merchantUpiId: null }), expected: { status: 'confirmed', verification: 'sms', smsId: 'sim-id-1' } },
    { case: 'odd paise survive the sample', entry: hold('p1', { amount: 12345 }), expected: { status: 'confirmed', verification: 'sms', amount: 12345 } },
    { case: 'lakhs with grouping survive the sample', entry: hold('p1', { amount: 1_23_456_78 }), expected: { status: 'confirmed', verification: 'sms', amount: 1_23_456_78 } },
  ])('$case', async ({ entry, expected }) => {
    // SMS reading is off and unavailable, as on web: the simulator still reaches the matcher.
    const { services, repos, events } = await setup({ permission: 'unavailable', settings: { smsEnabled: false }, entries: [entry] });
    const result = await services.simulator.simulatePayment('p1');
    expect(result.confirmed.map((e) => e.id)).toEqual(['p1']);
    expect(await repos.entries.get('p1')).toMatchObject(expected);
    expect(events.map((e) => e.type)).toEqual(['entries-changed', 'payment-confirmed']);
  });

  it.each<{ case: string; entries: Entry[]; entryId: string }>([
    { case: 'missing payment', entries: [], entryId: 'p1' },
    { case: 'payment no longer pending', entries: [hold('p1', { status: 'confirmed' })], entryId: 'p1' },
  ])('sampleDebitSms throws for a $case', async ({ entries, entryId }) => {
    const { services } = await setup({ entries });
    await expect(services.simulator.sampleDebitSms(entryId)).rejects.toThrow(/no longer waiting/);
  });

  it('sample SMS parses back to the payment', async () => {
    const { services } = await setup({ entries: [hold('p1')] });
    await expect(services.simulator.sampleDebitSms('p1')).resolves.toMatchObject({ id: 'sim-id-1', sender: 'AX-HDFCBK', receivedAt: NOW });
  });

  it('a reader without simulate throws', async () => {
    const card = new MemorySmsInboxRepository();
    const smsInbox: SmsInboxRepository = {
      permission: async () => 'granted' as const, requestPermission: async () => 'granted' as const, readSince: async () => [],
      cardAccess: () => card.cardAccess(), requestCardAccess: () => card.requestCardAccess(), publishCardState: (s) => card.publishCardState(s),
      listCardChoices: () => card.listCardChoices(), removeCardChoices: (ids) => card.removeCardChoices(ids),
    };
    const services = createServices({ ...memoryRepositories(), smsInbox }, { clock: fixedClock(NOW), ids: sequentialIds() });
    expect(services.simulator.canSimulate()).toBe(false);
    await expect(services.simulator.simulate(inbox('s1'))).rejects.toThrow(SmsSimulatorUnavailableError);
  });
});

// Story 29: the web "Simulate UPI notification" dev panel.
describe('SignalSimulatorService: UPI notifications', () => {
  it.each<{ case: string; title: string; body: string; expected: Partial<Entry>[] }>([
    { case: 'a payment notification is parsed, read and added by brand', title: '₹120 paid to Swiggy', body: '', expected: [{ walletId: 'food', amount: 12000, source: 'notification', status: 'confirmed', verification: 'notification', upiRef: null }] },
  ])('$case', async ({ title, body, expected }) => {
    const { repos, services } = await setup({ settings: { notificationsEnabled: false } });
    await services.simulator.simulateNotification({ app: 'gpay', title, body, postedAt: NOW });
    expect(await debits(repos)).toEqual(expected);
  });

  it('a notification that is not a payment is refused', async () => {
    const { services } = await setup();
    await expect(services.simulator.simulateNotification({ app: 'gpay', title: '₹500 received from Ravi', body: '', postedAt: NOW })).rejects.toThrow(NotPaymentNotificationError);
  });

  it('then the bank SMS for the same payment attaches: one entry, verification sms', async () => {
    const { repos, services } = await setup();
    const first = await services.simulator.simulateNotification(await services.simulator.sampleNotification(null));
    await services.simulator.simulateSmsFor(first.added[0].smsId!);
    expect(await debits(repos)).toEqual([{ walletId: 'food', amount: 12000, source: 'notification', status: 'confirmed', verification: 'sms', upiRef: expect.stringMatching(/^\d{12}$/) }]);
  });

  it('a pending bapp payment gets a notification for its amount and payee', async () => {
    const { services } = await setup({ entries: [hold('pay', { merchantName: 'Sharma Tea Stall' })] });
    await expect(services.simulator.sampleNotification('pay')).resolves.toEqual({ app: 'gpay', title: '₹200 paid to Sharma Tea Stall', body: 'UPI transaction completed', postedAt: NOW });
  });
});

