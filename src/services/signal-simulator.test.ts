import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import type { SmsInboxRepository } from '@/repositories/sms-inbox';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { Entry, Wallet } from '@/types/ledger';
import type { Mailbox } from '@/types/mail';
import type { InboxSms } from '@/types/payments';
import type { Settings } from '@/types/settings';

import { fixedClock } from './clock';
import type { AppEvent } from './events';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { EmailSimulatorUnavailableError, NotPaymentNotificationError, PaymentNotPendingError, SmsSimulatorUnavailableError } from './signal-simulator';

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
  // A sample SMS names an account, so a scan also emits `accounts-changed`; tracked-accounts.test.ts covers it.
  services.events.subscribe((e) => e.type !== 'accounts-changed' && events.push(e));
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
    const smsInbox: SmsInboxRepository = {
      permission: async () => 'granted' as const, requestPermission: async () => 'granted' as const, readSince: async () => [],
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


// SPEC.md section 5, where it works, and spec story 66: the web "Simulate bank email" panel drops
// an HDFC alert into the fake mailbox; Refresh then fetches it.
describe('SignalSimulatorService: bank email', () => {
  const MAILBOX = { id: 'web', address: 'you@example.com', state: 'connected', connectedAt: ONBOARDED } as const;

  async function emailSetup(entries: Entry[], mailboxes: Mailbox[] = [MAILBOX]) {
    const mail = new MemoryMailRepository([...mailboxes]);
    const repos = { ...memoryRepositories(), mail };
    const services = createServices(repos, { clock: fixedClock(NOW), ids: sequentialIds() });
    await repos.settings.set('onboardedAt', ONBOARDED, NOW);
    for (const w of WALLETS) await repos.wallets.insert(w, NOW);
    for (const e of entries) await repos.entries.insert(e, NOW);
    return { repos, services };
  }

  it.each<{ case: string; entries: Entry[]; entryId: string | null; expected: { entries: Partial<Entry>[]; review: number } }>([
    { case: 'a pending payment with a UPI ID: its email confirms it', entries: [hold('p1')], entryId: 'p1', expected: { entries: [{ status: 'confirmed', verification: 'email', smsId: 'e-web-sim-id-1' }], review: 0 } },
    { case: 'a pending payment without a UPI ID: its email (masked VPA) confirms it', entries: [hold('p1', { merchantUpiId: null })], entryId: 'p1', expected: { entries: [{ status: 'confirmed', verification: 'email' }], review: 0 } },
    { case: 'no pending payment: an unknown payee goes to To review', entries: [], entryId: null, expected: { entries: [], review: 1 } },
  ])('$case', async ({ entries, entryId, expected }) => {
    const { repos, services } = await emailSetup(entries);
    expect(services.simulator.canSimulateEmail()).toBe(true);
    await services.simulator.simulateBankEmail(entryId);
    // Nothing happens until Refresh fetches the mailbox.
    expect(await repos.paymentSignals.listByStatus('unassigned')).toEqual([]);
    await services.mailSync.refresh();
    const debits = (await repos.entries.list({ direction: 'out', limit: 10 })).items;
    expect(debits).toEqual(expected.entries.map((e) => expect.objectContaining(e)));
    expect(await repos.paymentSignals.listByStatus('unassigned')).toHaveLength(expected.review);
  });

  // Ticket 14 on web: with a second fake mailbox the alert lands in both, and Refresh still makes one entry.
  it.each<{ case: string; entries: Entry[]; entryId: string | null; expected: { entries: Partial<Entry>[]; review: number; signals: number } }>([
    { case: 'a pending payment: confirmed once', entries: [hold('p1')], entryId: 'p1', expected: { entries: [{ status: 'confirmed', verification: 'email' }], review: 0, signals: 1 } },
    { case: 'an unknown payee: one To review row', entries: [], entryId: null, expected: { entries: [], review: 1, signals: 1 } },
  ])('two mailboxes, $case', async ({ entries, entryId, expected }) => {
    const { repos, services } = await emailSetup(entries, [MAILBOX, { ...MAILBOX, id: 'mb2', address: 'second@example.com' }]);
    await services.simulator.simulateBankEmail(entryId);
    await services.mailSync.refresh();
    expect((await repos.entries.list({ direction: 'out', limit: 10 })).items).toEqual(expected.entries.map((e) => expect.objectContaining(e)));
    expect(await repos.paymentSignals.listByStatus('unassigned')).toHaveLength(expected.review);
    // The alert was read from both mailboxes, and saved once.
    expect(repos.mail.calls.filter((c) => c.kind === 'read').map((c) => c.mailboxId).sort()).toEqual(['mb2', 'web']);
    const saved = await Promise.all(['e-web-sim-id-1', 'e-mb2-sim-id-1'].map((id) => repos.paymentSignals.get(id)));
    expect(saved.filter((s) => s !== null)).toHaveLength(expected.signals);
  });

  it.each<{ case: string; entries: Entry[]; entryId: string | null; mailboxes: (typeof MAILBOX)[]; error: unknown }>([
    { case: 'a payment that is no longer pending', entries: [hold('p1', { status: 'confirmed', verification: 'manual' })], entryId: 'p1', mailboxes: [MAILBOX], error: PaymentNotPendingError },
    { case: 'no connected mailbox', entries: [], entryId: null, mailboxes: [], error: EmailSimulatorUnavailableError },
  ])('refuses: $case', async ({ entries, entryId, mailboxes, error }) => {
    const { services } = await emailSetup(entries, mailboxes);
    await expect(services.simulator.simulateBankEmail(entryId)).rejects.toBeInstanceOf(error);
  });

  // Stories 58 and 59 on web: "Simulate unreadable bank email" drops an HDFC alert whose amount
  // cannot be read, so the count and Share sample can be seen.
  it('unreadable email: Refresh counts it as unreadable and nothing reaches To review', async () => {
    const { repos, services } = await emailSetup([]);
    await services.simulator.simulateUnreadableBankEmail();
    await expect(services.paymentDetection.unreadableEmails()).resolves.toBeNull();
    await services.mailSync.refresh();
    await expect(services.paymentDetection.unreadableEmails()).resolves.toEqual({ count: 1, line: "1 bank email couldn't be read" });
    expect(await repos.paymentSignals.listByStatus('unassigned')).toEqual([]);
  });

  // SPEC.md section 5, new account found, on web: after the pick, an alert from account XX5678 is
  // held and asks "Track its debits?" in Settings.
  it.each<{ case: string; account: string | undefined; expected: { review: number; held: number; questions: string[] } }>([
    { case: 'the usual account XX4321, tracked: To review', account: undefined, expected: { review: 1, held: 0, questions: [] } },
    { case: 'a new account XX5678: held, and Settings asks', account: '5678', expected: { review: 0, held: 1, questions: ['HDFC Bank XX5678'] } },
  ])('after the pick, $case', async ({ account, expected }) => {
    const { repos, services } = await emailSetup([]);
    await services.trackedAccounts.pick([{ bankId: 'hdfc', last4: '4321' }], [{ bankId: 'hdfc', last4: '4321' }]);
    await services.simulator.simulateBankEmail(null, account);
    await services.mailSync.refresh();
    expect(await repos.paymentSignals.listByStatus('unassigned')).toHaveLength(expected.review);
    expect(await repos.paymentSignals.listByStatus('held')).toHaveLength(expected.held);
    expect((await services.trackedAccounts.undecided()).map((a) => a.label)).toEqual(expected.questions);
  });

  // Ticket 19 on web: "Simulate unsupported bank email" drops a Canara Bank alert. The day's discovery
  // already ran at app open, so the simulator makes the next Refresh discover again.
  it('unsupported bank email: after a discovery today, the next Refresh still counts it, and nothing reaches To review', async () => {
    const { repos, services } = await emailSetup([]);
    await services.mailSync.refresh();
    await services.simulator.simulateUnsupportedBankEmail();
    await expect(services.paymentDetection.unsupportedBanks()).resolves.toEqual([]);
    await services.mailSync.refresh();
    await expect(services.paymentDetection.unsupportedBanks()).resolves.toEqual([
      { key: 'canara', name: 'Canara Bank', line: 'Found alerts from Canara Bank. Not supported yet', detail: '1 alert' },
    ]);
    expect(await repos.paymentSignals.listByStatus('unassigned')).toEqual([]);
  });

  it('unsupported bank email refuses with no connected mailbox', async () => {
    const { services } = await emailSetup([], []);
    await expect(services.simulator.simulateUnsupportedBankEmail()).rejects.toBeInstanceOf(EmailSimulatorUnavailableError);
  });

  it('unreadable email refuses with no connected mailbox', async () => {
    const { services } = await emailSetup([], []);
    await expect(services.simulator.simulateUnreadableBankEmail()).rejects.toBeInstanceOf(EmailSimulatorUnavailableError);
  });
});
