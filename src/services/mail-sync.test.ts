import { MailMessageGoneError } from '@/repositories/mail';
import { MemoryMailRepository, READ_UNITS, SEARCH_UNITS, SENDER_UNITS } from '@/repositories/mail/memory';
import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { Entry, Wallet } from '@/types/ledger';
import type { Mailbox, MailMessage } from '@/types/mail';
import type { InboxSms, PaymentSignal } from '@/types/payments';
import type { Settings } from '@/types/settings';
import type { NotificationSignal } from '@/types/signals';

import * as bankEmailParse from './bank-email-parse';
import { BANK_PROFILES, HDFC } from './bank-profiles';
import { movableClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { DISCOVERY } from './mail-search-plan';
import type { MailFetchResult } from './mail-sync';

const CONNECTED = '2026-12-01T00:00:00.000Z';
/** The budget month the tests run in starts at midnight on 1 December, India time. */
const MONTH_START = '2026-11-30T18:30:00.000Z';
const T0 = Date.parse('2026-12-14T05:00:00.000Z');
const MIN = 60_000;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const REF = '634812345678';
const MAILBOX: Mailbox = { id: 'mb1', address: 'me@example.com', state: 'connected', connectedAt: CONNECTED };

const wallet = (id: string, over: Partial<Wallet> = {}): Wallet => ({
  id, name: id, icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 100000, unusedMoney: 'expire',
  period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null, ...over,
});
const WALLETS = [
  wallet('food', { name: 'Food', categoryTag: 'food', sortOrder: 0 }),
  wallet('travel', { name: 'Travel', categoryTag: 'travel', sortOrder: 1 }),
  wallet('other', { name: 'Other', isSystem: true, monthlyAmount: 0, sortOrder: 9 }),
];

/**
 * An HDFC UPI debit alert (template in bank-email-parse.test.ts), sent `ms` after T0 and received
 * by the mailbox at the same time unless `receivedMs` says otherwise.
 */
function hdfcEmail(id: string, ms: number, over: { rupees?: string; vpa?: string; name?: string; ref?: string; from?: string; sentence?: string; receivedMs?: number } = {}): MailMessage {
  const { rupees = '200.00', vpa = 'sharmatea@ybl', name = 'SHARMA TEA STALL', ref = REF, from = 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>' } = over;
  const sentence = over.sentence ?? `Rs.${rupees} has been debited from account 4321 to VPA ${vpa} ${name} on 14-12-26. Your UPI transaction reference number is ${ref}.`;
  return {
    id, from, subject: '❗  You have done a UPI txn. Check details!',
    body: `Dear Customer,\n\n${sentence}\n\nIf you did not authorize this transaction, please report it immediately by calling 18002586161.\n\nWarm Regards,\nHDFC Bank`,
    sentAt: at(ms), receivedAt: at(over.receivedMs ?? ms),
  };
}

/** An HDFC debit SMS `ms` after T0 for the same payment as the default email. */
const hdfcSms = (id: string, ms: number, vpa = 'sharmatea@ybl'): InboxSms => ({
  id, sender: 'AX-HDFCBK', receivedAt: at(ms), body: `Rs.200.00 debited from a/c **4321 on 14-12-26 to VPA ${vpa}(UPI Ref No ${REF}). Not you? Call 18002586161`,
});

const payment = (id: string, over: Partial<Entry> = {}): Entry => ({
  id, walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12', occurredAt: at(0), resolvedAt: null,
  source: 'qr', verification: null, merchantUpiId: 'sharmatea@ybl', merchantName: 'Sharma Tea Stall', merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false, ...over,
});

/** A GPay notification `ms` after T0 for the same payment as the default email: no reference, no UPI ID. */
const gpay = (id: string, ms: number): NotificationSignal => ({
  id, app: 'gpay', postedAt: at(ms), amount: 20000, payeeUpiId: null, payeeName: 'Sharma Tea Stall', upiRef: null,
});

/** One step: deliver what it lists at its time, then tap Refresh. `restart` builds the services again (fetch state lost). */
type Step = { ms: number; emails?: MailMessage[]; sms?: InboxSms[]; notifications?: NotificationSignal[]; restart?: boolean; loseConsent?: boolean };
type Setup = { entries?: Entry[]; settings?: Partial<Settings>; steps: Step[] };

async function run(s: Setup) {
  const clock = movableClock(at(0));
  const mail = new MemoryMailRepository([MAILBOX]);
  const smsInbox = new MemorySmsInboxRepository('granted');
  const paymentNotifications = new MemoryPaymentNotificationsRepository('granted');
  const repos = { ...memoryRepositories(), mail, smsInbox, paymentNotifications };
  const build = () => createServices(repos, { clock, ids: sequentialIds() });
  let services = build();
  const settings: Partial<Settings> = { onboardedAt: CONNECTED, smsEnabled: true, notificationsEnabled: true, ...s.settings };
  for (const [key, value] of Object.entries(settings)) await repos.settings.set(key as keyof Settings, value as never, at(0));
  for (const w of WALLETS) await repos.wallets.insert(w, at(0));
  for (const e of s.entries ?? []) await repos.entries.insert(e, at(0));
  const results = [];
  for (const step of s.steps) {
    clock.set(at(step.ms));
    if (step.restart) services = build();
    if (step.loseConsent) mail.loseConsent('mb1');
    for (const m of step.emails ?? []) mail.deliver('mb1', m);
    for (const m of step.sms ?? []) smsInbox.simulate(m);
    for (const n of step.notifications ?? []) paymentNotifications.simulate(n, null);
    results.push(await services.mailSync.refresh());
  }
  return { repos, mail, results };
}

type EntryOutcome = { walletId: string; amount: number; source: string; status: string; verification: string | null; upiRef: string | null };

async function outcome(repos: Awaited<ReturnType<typeof run>>['repos'], ids: string[]) {
  const page = await repos.entries.list({ direction: 'out', limit: 50 });
  const entries: EntryOutcome[] = page.items
    .filter((e) => e.kind === 'debit')
    .map((e) => ({ walletId: e.walletId, amount: e.amount, source: e.source, status: e.status, verification: e.verification, upiRef: e.upiRef }));
  const signals: Record<string, string> = {};
  for (const id of ids) signals[id] = (await repos.paymentSignals.get(id))?.status ?? 'none';
  return { entries, signals };
}

const e = (walletId: string, source: string, verification: string, over: Partial<EntryOutcome> = {}): EntryOutcome => ({
  walletId, amount: 20000, source, status: 'confirmed', verification, upiRef: REF, ...over,
});
const ID = 'e-mb1-m1';
/** A first sync reading one alert: its search, the day's count search (nothing to count) and the read. */
const FIRST_SYNC_UNITS = 2 * SEARCH_UNITS + READ_UNITS;

// SPEC.md section 5, bank email, and .scratch/bank-email/spec.md: Refresh fetches the connected
// mailbox, and the scan treats an email signal like any other source.
describe('MailSyncService.refresh: a bank email to an entry', () => {
  it.each<{ case: string; setup: Setup; expected: { entries: EntryOutcome[]; signals: Record<string, string> } }>([
    {
      case: 'a ₹200 payment started in bapp, then its HDFC email: confirmed, verification email',
      setup: { entries: [payment('pay')], steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }] },
      expected: { entries: [e('food', 'qr', 'email')], signals: { [ID]: 'matched' } },
    },
    {
      case: 'no pending payment, a known brand: added to Food from the email',
      setup: { steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { vpa: 'swiggy@icici', name: 'SWIGGY' })] }] },
      expected: { entries: [e('food', 'email', 'email')], signals: { [ID]: 'assigned' } },
    },
    {
      case: 'no pending payment, a travel brand: added to Travel',
      setup: { steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { vpa: 'uber@icici', name: 'UBER INDIA' })] }] },
      expected: { entries: [e('travel', 'email', 'email')], signals: { [ID]: 'assigned' } },
    },
    {
      case: 'no pending payment, unknown payee: To review',
      setup: { steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { vpa: 'ravi@okicici', name: 'RAVI KUMAR' })] }] },
      expected: { entries: [], signals: { [ID]: 'unassigned' } },
    },
    {
      case: 'Refresh twice: the email read twice makes one signal',
      setup: { entries: [payment('pay')], steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }, { ms: 4 * MIN }] },
      expected: { entries: [e('food', 'qr', 'email')], signals: { [ID]: 'matched' } },
    },
    {
      case: 'bapp restarts between two Refreshes: read again, still one signal',
      setup: { steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { vpa: 'ravi@okicici', name: 'RAVI KUMAR' })] }, { ms: 4 * MIN, restart: true }] },
      expected: { entries: [], signals: { [ID]: 'unassigned' } },
    },
    {
      case: 'a credit email: nothing saved',
      setup: { steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { sentence: `Rs.500.00 is successfully credited to your account **4321 by VPA friend@okaxis ASHA RAO on 14-12-26. Your UPI transaction reference number is ${REF}.` })] }] },
      expected: { entries: [], signals: { [ID]: 'none' } },
    },
    {
      case: 'an unreadable alert: nothing saved',
      setup: { steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { sentence: 'Your UPI payment has been debited. View the details in the HDFC Bank app.' })] }] },
      expected: { entries: [], signals: { [ID]: 'none' } },
    },
    {
      case: 'an email sent before the mailbox connected is never a signal, even when received after',
      setup: { steps: [{ ms: 3 * MIN, emails: [{ ...hdfcEmail('m1', MIN, { vpa: 'ravi@okicici', name: 'RAVI KUMAR' }), sentAt: '2026-11-30T23:59:00.000Z', receivedAt: '2026-12-01T00:01:00.000Z' }] }] },
      expected: { entries: [], signals: { [ID]: 'none' } },
    },
    {
      case: 'SPEC.md section 12: the email 2 hours after the payment auto-confirmed raises it to email by signal time',
      setup: { entries: [payment('pay', { status: 'confirmed', verification: 'auto', resolvedAt: at(30 * MIN) })], steps: [{ ms: 120 * MIN, emails: [hdfcEmail('m1', MIN, { receivedMs: 2 * MIN })] }] },
      expected: { entries: [e('food', 'qr', 'email')], signals: { [ID]: 'matched' } },
    },
    {
      case: 'SMS first, then the bank email: one entry, verification stays sms',
      setup: { entries: [payment('pay')], steps: [{ ms: MIN, sms: [hdfcSms('s1', 30_000)] }, { ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }] },
      expected: { entries: [e('food', 'qr', 'sms')], signals: { s1: 'matched', [ID]: 'matched' } },
    },
    {
      case: 'bank email first, then the SMS: one entry, verification stays email',
      setup: { entries: [payment('pay')], steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }, { ms: 4 * MIN, sms: [hdfcSms('s1', MIN + 30_000)] }] },
      expected: { entries: [e('food', 'qr', 'email')], signals: { [ID]: 'matched', s1: 'matched' } },
    },
    {
      case: 'GPay notification confirms the payment, then the bank email pairs with it and raises it to email',
      setup: { entries: [payment('pay')], steps: [{ ms: MIN, notifications: [gpay('n-gpay-1', 30_000)] }, { ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }] },
      expected: { entries: [e('food', 'qr', 'email')], signals: { 'n-gpay-1': 'matched', [ID]: 'matched' } },
    },
    {
      case: 'bank email confirms the payment, then the GPay notification pairs with it: verification stays email',
      setup: { entries: [payment('pay')], steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }, { ms: 4 * MIN, notifications: [gpay('n-gpay-1', MIN + 30_000)] }] },
      expected: { entries: [e('food', 'qr', 'email')], signals: { [ID]: 'matched', 'n-gpay-1': 'matched' } },
    },
    {
      case: 'outside payment: SMS to Food by brand, then its email joins: one entry',
      setup: { steps: [{ ms: MIN, sms: [hdfcSms('s1', 30_000, 'swiggy@icici')] }, { ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { vpa: 'swiggy@icici', name: 'SWIGGY' })] }] },
      expected: { entries: [e('food', 'sms', 'sms')], signals: { s1: 'assigned', [ID]: 'matched' } },
    },
    // Ticket 11: up to three signals for one payment, each source pairing one to one with each other source.
    {
      case: 'GPay notification and SMS confirm the payment, then the bank email joins them: one entry, verification stays sms',
      setup: { entries: [payment('pay')], steps: [{ ms: MIN, notifications: [gpay('n-gpay-1', 20_000)], sms: [hdfcSms('s1', 40_000)] }, { ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }] },
      expected: { entries: [e('food', 'qr', 'sms')], signals: { 'n-gpay-1': 'matched', s1: 'matched', [ID]: 'matched' } },
    },
    {
      case: 'bank email confirms the payment, then the GPay notification and SMS join it: verification stays email',
      setup: { entries: [payment('pay')], steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }, { ms: 4 * MIN, notifications: [gpay('n-gpay-1', 70_000)], sms: [hdfcSms('s1', 80_000)] }] },
      expected: { entries: [e('food', 'qr', 'email')], signals: { [ID]: 'matched', 'n-gpay-1': 'matched', s1: 'matched' } },
    },
    {
      case: 'the bank email fetched 2 hours late joins the notification and SMS by signal time: still one entry',
      setup: { entries: [payment('pay')], steps: [{ ms: MIN, notifications: [gpay('n-gpay-1', 20_000)], sms: [hdfcSms('s1', 40_000)] }, { ms: 120 * MIN, emails: [hdfcEmail('m1', MIN)] }] },
      expected: { entries: [e('food', 'qr', 'sms')], signals: { 'n-gpay-1': 'matched', s1: 'matched', [ID]: 'matched' } },
    },
    {
      case: 'outside payment, unknown payee: notification, SMS and email make one To review row',
      setup: { steps: [{ ms: MIN, notifications: [gpay('n-gpay-1', 20_000)], sms: [hdfcSms('s1', 40_000)] }, { ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }] },
      expected: { entries: [], signals: { 'n-gpay-1': 'unassigned', s1: 'matched', [ID]: 'matched' } },
    },
    {
      // Ticket 11 review: the notification is outside the email's 10-minute window and the email has no
      // reference, so only its link to the SMS loads it.
      case: 'notification and SMS 9 minutes apart in To review, then an email with no reference 9 minutes after the SMS: it joins them, one To review row',
      setup: {
        steps: [
          { ms: 12 * MIN, notifications: [gpay('n-gpay-1', 0)], sms: [hdfcSms('s1', 9 * MIN)] },
          { ms: 20 * MIN, emails: [hdfcEmail('m1', 18 * MIN, { sentence: 'Rs.200.00 has been debited from account 4321 to VPA sharmatea@ybl SHARMA TEA STALL on 14-12-26.' })] },
        ],
      },
      expected: { entries: [], signals: { 'n-gpay-1': 'unassigned', s1: 'matched', [ID]: 'matched' } },
    },
    {
      case: 'SBI-style email with no reference, 4 minutes after the SMS: pairs by amount and time, one entry',
      setup: {
        steps: [
          { ms: MIN, sms: [hdfcSms('s1', 30_000, 'swiggy@icici')] },
          { ms: 6 * MIN, emails: [hdfcEmail('m1', 4 * MIN + 30_000, { sentence: 'Rs.200.00 has been debited from account 4321 to VPA swiggy@icici SWIGGY on 14-12-26.' })] },
        ],
      },
      expected: { entries: [e('food', 'sms', 'sms')], signals: { s1: 'assigned', [ID]: 'matched' } },
    },
    {
      case: 'two ₹200 payments a minute apart, emails only: two entries',
      setup: {
        steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { vpa: 'swiggy@icici', name: 'SWIGGY' }), hdfcEmail('m2', 2 * MIN, { vpa: 'swiggy@icici', name: 'SWIGGY', ref: '634812345679' })] }],
      },
      expected: { entries: [e('food', 'email', 'email', { upiRef: '634812345679' }), e('food', 'email', 'email')], signals: { [ID]: 'assigned', 'e-mb1-m2': 'assigned' } },
    },
    {
      case: 'an email from a sender that is not a supported bank is never read',
      setup: { steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { from: 'friend@example.com', vpa: 'ravi@okicici', name: 'RAVI KUMAR' })] }] },
      expected: { entries: [], signals: { [ID]: 'none' } },
    },
    {
      case: 'a mailbox that lost consent is not read; the SMS still confirms the payment',
      setup: { entries: [payment('pay')], steps: [{ ms: 3 * MIN, loseConsent: true, emails: [hdfcEmail('m1', MIN)], sms: [hdfcSms('s1', 30_000)] }] },
      expected: { entries: [e('food', 'qr', 'sms')], signals: { s1: 'matched', [ID]: 'none' } },
    },
  ])('$case', async ({ setup, expected }) => {
    const { repos } = await run(setup);
    await expect(outcome(repos, Object.keys(expected.signals))).resolves.toEqual(expected);
  });
});

// Spec, mail sync steps 3 to 5 and 10, and what the fake mailbox was asked.
describe('MailSyncService.fetch: searches, reads and units', () => {
  it.each<{ case: string; settings?: Partial<Settings>; steps: Step[]; expected: { searches: string[]; reads: string[]; fetch: MailFetchResult } }>([
    {
      case: 'first sync searches every bank with a profile from the start of the budget month and reads the alert',
      steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }],
      expected: { searches: [MONTH_START], reads: ['m1'], fetch: { read: 1, queued: 1, unreadable: {}, units: FIRST_SYNC_UNITS, needsReconnect: [], skipped: {}, waitUntil: null, mailboxes: 1, cards: 1 } },
    },
    {
      case: 'the next fetch searches from the last fetch minus 10 minutes and skips messages read before',
      steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }, { ms: 40 * MIN }],
      expected: { searches: [MONTH_START, at(-7 * MIN)], reads: ['m1'], fetch: { read: 0, queued: 0, unreadable: {}, units: SEARCH_UNITS, needsReconnect: [], skipped: {}, waitUntil: null, mailboxes: 1, cards: 0 } },
    },
    {
      case: 'an unreadable alert is counted for its bank',
      steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { sentence: 'Your UPI payment has been debited.' })] }],
      expected: { searches: [MONTH_START], reads: ['m1'], fetch: { read: 1, queued: 0, unreadable: { hdfc: 1 }, units: FIRST_SYNC_UNITS, needsReconnect: [], skipped: {}, waitUntil: null, mailboxes: 1, cards: 0 } },
    },
    {
      case: 'a credit is read but not queued and not unreadable',
      steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { sentence: 'Rs.500.00 is successfully credited to your account **4321 on 14-12-26.' })] }],
      expected: { searches: [MONTH_START], reads: ['m1'], fetch: { read: 1, queued: 0, unreadable: {}, units: FIRST_SYNC_UNITS, needsReconnect: [], skipped: {}, waitUntil: null, mailboxes: 1, cards: 0 } },
    },
    {
      case: 'a new mailbox after the pick still reads the budget month, for the accounts it holds',
      settings: { trackedAccountsPicked: true },
      steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }],
      expected: { searches: [MONTH_START], reads: ['m1'], fetch: { read: 1, queued: 1, unreadable: {}, units: FIRST_SYNC_UNITS, needsReconnect: [], skipped: {}, waitUntil: null, mailboxes: 1, cards: 0 } },
    },
    {
      case: 'lost consent: no search, the mailbox is reported',
      steps: [{ ms: 3 * MIN, loseConsent: true, emails: [hdfcEmail('m1', MIN)] }],
      expected: { searches: [], reads: [], fetch: { read: 0, queued: 0, unreadable: {}, units: 0, needsReconnect: ['mb1'], skipped: {}, waitUntil: null, mailboxes: 0, cards: 0 } },
    },
  ])('$case', async ({ settings, steps, expected }) => {
    const { mail, results } = await run({ settings, steps });
    // The first sync is also the day's discovery: its count search is checked in "daily discovery" below.
    const searches = mail.calls.flatMap((c) => (c.kind === 'search' && !c.query.senderDomains?.includes('bank.in') ? [c.query] : []));
    expect(searches.map((q) => q.receivedAfter)).toEqual(expected.searches);
    for (const q of searches) expect(q.senders).toEqual(q.receivedAfter === MONTH_START ? BANK_PROFILES.flatMap((p) => p.senders) : HDFC.senders);
    expect(mail.calls.flatMap((c) => (c.kind === 'read' ? [c.messageId] : []))).toEqual(expected.reads);
    expect(results[results.length - 1].fetch).toEqual(expected.fetch);
  });

  it('a rate-limit error pauses the Refresh for back-off and the next one reads the email', async () => {
    const clock = movableClock(at(3 * MIN));
    const mail = new MemoryMailRepository([MAILBOX]);
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    const services = createServices(repos, { clock, ids: sequentialIds() });
    mail.deliver('mb1', hdfcEmail('m1', MIN, { vpa: 'ravi@okicici', name: 'RAVI KUMAR' }));
    mail.rateLimit();
    await expect(services.mailSync.refresh()).resolves.toMatchObject({ paused: 'Paused: Gmail asked bapp to slow down' });
    clock.advance(MIN);
    await services.mailSync.refresh();
    expect((await repos.paymentSignals.get(ID))?.status).toBe('unassigned');
  });
});

// Spec, mail sync, first sync: read the current budget month to list accounts and ask "Pick the
// accounts to track". Only debits with a signal time after the connection become signals (story 28).
describe('MailSyncService: first sync lists accounts', () => {
  /** An HDFC alert from account `last4` printed on `day` (no time), sent at `iso`. */
  const alert = (id: string, iso: string, last4: string, day: string, ref: string) =>
    hdfcEmail(id, Date.parse(iso) - T0, { sentence: `Rs.150.00 has been debited from account ${last4} to VPA ravi@okicici RAVI KUMAR on ${day}. Your UPI transaction reference number is ${ref}.` });

  it('lists the accounts of the month, imports only debits after the connection', async () => {
    const { repos, results } = await run({
      steps: [{
        ms: 3 * MIN,
        emails: [
          alert('last-month', '2026-11-30T18:29:00.000Z', '1111', '30-11-26', '634800000001'),
          alert('before', '2026-11-30T20:00:00.000Z', '9876', '01-12-26', '634800000002'),
          alert('after', at(MIN), '4321', '14-12-26', '634800000003'),
        ],
      }],
    });
    const services = createServices(repos, { clock: movableClock(at(4 * MIN)), ids: sequentialIds() });
    expect((await services.trackedAccounts.pickList()).map((a) => `${a.label} ${a.state}`)).toEqual(['HDFC Bank XX4321 undecided', 'HDFC Bank XX9876 undecided']);
    expect(results[0].fetch.queued).toBe(1);
    expect(await repos.paymentSignals.get('e-mb1-before')).toBeNull();
    expect(await repos.paymentSignals.get('e-mb1-last-month')).toBeNull();
    expect((await repos.paymentSignals.get('e-mb1-after'))?.status).toBe('unassigned');
    expect(await services.trackedAccounts.pickNeeded()).toBe(true);
  });

  it('an account seen only before the connection is listed, and ignored when the pick leaves it unticked', async () => {
    const { repos } = await run({
      steps: [{ ms: 3 * MIN, emails: [alert('before', '2026-11-30T20:00:00.000Z', '9876', '01-12-26', '634800000002')] }],
    });
    const clock = movableClock(at(4 * MIN));
    const services = createServices(repos, { clock, ids: sequentialIds() });
    await services.trackedAccounts.pick([]);
    expect((await services.trackedAccounts.view()).accounts.map((a) => `${a.label} ${a.state}`)).toEqual(['HDFC Bank XX9876 ignored']);
  });

  /**
   * `count` alerts received on 1 December before the connection, newest first: the newest from
   * 4321, the oldest from 9876, the rest from 5555.
   */
  const monthAlerts = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      alert(`m${i}`, new Date(Date.parse('2026-11-30T23:00:00.000Z') - i * MIN).toISOString(), i === 0 ? '4321' : i === count - 1 ? '9876' : '5555', '01-12-26', String(634800000100 + i)),
    );

  /** Two Refreshes on a first sync: the first at `at(3 * MIN)`, the second at `secondAt`. */
  async function twoRefreshes(over: { alerts: MailMessage[]; fetchState?: Settings['mailFetch']; secondAt: string; disturb?: (mail: MemoryMailRepository) => void }) {
    const clock = movableClock(at(3 * MIN));
    const mail = new MemoryMailRepository([MAILBOX]);
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    if (over.fetchState) await repos.settings.set('mailFetch', over.fetchState, at(0));
    for (const m of over.alerts) mail.deliver('mb1', m);
    over.disturb?.(mail);
    const services = createServices(repos, { clock, ids: sequentialIds() });
    const accounts = async () => (await repos.trackedAccounts.list()).map((a) => a.last4);
    const reads = () => mail.calls.flatMap((c) => (c.kind === 'read' ? [c.messageId] : []));
    const first = await services.mailSync.refresh();
    const after1 = { reads: reads().length, accounts: await accounts(), skipped: first.fetch.skipped };
    clock.set(over.secondAt);
    await services.mailSync.refresh();
    return {
      after1,
      searches: mail.calls.flatMap((c) => (c.kind === 'search' && !c.query.senderDomains?.includes('bank.in') ? [c.query.receivedAfter] : [])),
      secondReads: reads().slice(after1.reads),
      readTwice: reads().length - new Set(reads()).size,
      accounts: await accounts(),
      lastSuccessAt: (await repos.settings.get('mailFetch'))?.mailboxes.mb1.lastSuccessAt,
    };
  }

  // Spec, fetch limits: a fetch the gate stops keeps what it read, and goes on later. A first sync
  // stays a first sync until one reads everything: it searches the month again and reads only what is left.
  it.each<{ case: string; alerts: number; fetchState?: Settings['mailFetch']; secondAt: string; disturb?: (mail: MemoryMailRepository) => void; expected: unknown }>([
    {
      case: 'the pace stops it after 50 reads: 4321 and 5555 kept, the next minute reads only the last alert',
      alerts: 51,
      secondAt: at(4 * MIN),
      expected: {
        after1: { reads: 50, accounts: ['4321', '5555'], skipped: {} },
        searches: [MONTH_START, MONTH_START], secondReads: ['m50'], readTwice: 0, accounts: ['4321', '5555', '9876'], lastSuccessAt: at(4 * MIN),
      },
    },
    {
      case: 'the daily fuse stops it after one read: 4321 kept, after midnight the month is searched again',
      alerts: 2,
      fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 9_990 } },
      secondAt: '2026-12-14T18:31:00.000Z',
      expected: {
        after1: { reads: 1, accounts: ['4321'], skipped: { mb1: 'fuse' } },
        searches: [MONTH_START, MONTH_START], secondReads: ['m1'], readTwice: 0, accounts: ['4321', '9876'], lastSuccessAt: '2026-12-14T18:31:00.000Z',
      },
    },
    {
      case: 'a rate-limit error on the second read: 4321 kept, after back-off the month is searched again',
      alerts: 2,
      secondAt: at(4 * MIN),
      disturb: (mail) => {
        const read = mail.read.bind(mail);
        mail.read = async (mailboxId, messageId) => {
          const result = await read(mailboxId, messageId);
          if (messageId === 'm0') mail.rateLimit(1);
          return result;
        };
      },
      expected: {
        after1: { reads: 1, accounts: ['4321'], skipped: { mb1: 'backoff' } },
        searches: [MONTH_START, MONTH_START], secondReads: ['m1'], readTwice: 0, accounts: ['4321', '9876'], lastSuccessAt: at(4 * MIN),
      },
    },
  ])('stopped partway, $case', async ({ alerts, fetchState, secondAt, disturb, expected }) => {
    await expect(twoRefreshes({ alerts: monthAlerts(alerts), fetchState, secondAt, disturb })).resolves.toEqual(expected);
  });

  it('saving the accounts fails: the error is thrown, units and the queued signal are kept, the next fetch reads the email again', async () => {
    const clock = movableClock(at(3 * MIN));
    const mail = new MemoryMailRepository([MAILBOX]);
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    const services = createServices(repos, { clock, ids: sequentialIds() });
    mail.deliver('mb1', hdfcEmail('m1', MIN, { vpa: 'ravi@okicici', name: 'RAVI KUMAR' }));
    const noteSeen = repos.trackedAccounts.noteSeen.bind(repos.trackedAccounts);
    repos.trackedAccounts.noteSeen = jest.fn().mockRejectedValueOnce(new Error('disk full')).mockImplementation(noteSeen);

    await expect(services.mailSync.refresh()).rejects.toThrow('disk full');
    const state = await services.settings.get('mailFetch');
    expect({ units: state.day?.units, read: state.mailboxes.mb1?.read, lastSuccessAt: state.mailboxes.mb1?.lastSuccessAt }).toEqual({ units: FIRST_SYNC_UNITS, read: {}, lastSuccessAt: null });
    // The scan reads the queue without a fetch.
    await services.sms.scanAndMatch();
    expect((await repos.paymentSignals.get(ID))?.status).toBe('unassigned');

    clock.advance(MIN);
    await services.mailSync.refresh();
    expect(mail.calls.flatMap((c) => (c.kind === 'read' ? [c.messageId] : []))).toEqual(['m1', 'm1']);
    expect((await repos.trackedAccounts.list()).map((a) => a.last4)).toEqual(['4321']);
    expect((await repos.settings.get('mailFetch'))?.mailboxes.mb1.lastSuccessAt).toBe(at(4 * MIN));
  });

  it('a read fails and saving the accounts fails too: the read error is thrown, units are kept', async () => {
    const clock = movableClock(at(3 * MIN));
    const mail = new MemoryMailRepository([MAILBOX]);
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    const services = createServices(repos, { clock, ids: sequentialIds() });
    for (const m of monthAlerts(2)) mail.deliver('mb1', m);
    const read = mail.read.bind(mail);
    mail.read = async (mailboxId, messageId) => {
      if (messageId === 'm1') throw new Error('network');
      return read(mailboxId, messageId);
    };
    repos.trackedAccounts.noteSeen = jest.fn().mockRejectedValue(new Error('disk full'));

    await expect(services.mailSync.refresh()).rejects.toThrow('network');
    expect((await services.settings.get('mailFetch')).day?.units).toBe(SEARCH_UNITS + READ_UNITS);
  });
});

// Spec, signal pipeline: the scan reads queued email signals from its cursor. A scan that runs while
// a fetch is still reading moves the cursor; what the fetch queues after that still reaches the scan.
describe('MailSyncService: a scan during a slow fetch', () => {
  it.each<{ case: string; readMs: number }>([
    { case: 'reads take 1 minute', readMs: MIN },
    { case: 'reads take 5 minutes, past the 2-minute scan overlap', readMs: 5 * MIN },
  ])('$case: the email still reaches To review', async ({ readMs }) => {
    const clock = movableClock(at(3 * MIN));
    const mail = new MemoryMailRepository([MAILBOX]);
    const smsInbox = new MemorySmsInboxRepository('granted');
    const repos = { ...memoryRepositories(), mail, smsInbox };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    await repos.settings.set('smsEnabled', true, at(0));
    const services = createServices(repos, { clock, ids: sequentialIds() });
    const read = mail.read.bind(mail);
    // The read is slow, and the app's poll scans while it waits.
    mail.read = async (mailboxId, messageId) => {
      clock.advance(readMs);
      await services.sms.scanAndMatch();
      return read(mailboxId, messageId);
    };
    mail.deliver('mb1', hdfcEmail('m1', MIN, { vpa: 'ravi@okicici', name: 'RAVI KUMAR' }));
    await services.mailSync.refresh();
    expect((await repos.paymentSignals.get(ID))?.status).toBe('unassigned');
  });

  it('two Refresh taps at once make one fetch', async () => {
    const clock = movableClock(at(3 * MIN));
    const mail = new MemoryMailRepository([MAILBOX]);
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    const services = createServices(repos, { clock, ids: sequentialIds() });
    mail.deliver('mb1', hdfcEmail('m1', MIN, { vpa: 'ravi@okicici', name: 'RAVI KUMAR' }));
    const [a, b] = await Promise.all([services.mailSync.refresh(), services.mailSync.refresh()]);
    expect(a.fetch).toEqual(b.fetch);
    // The read search, the read, and the first sync's count search.
    expect(mail.calls.map((c) => c.kind)).toEqual(['search', 'read', 'search']);
    expect((await repos.paymentSignals.get(ID))?.status).toBe('unassigned');
  });
});

// SPEC.md section 5, bank email privacy, and spec signal time: only parsed fields are saved.
describe('MailSyncService: what is saved', () => {
  it('saves only the parsed fields, with the sent-date header as the signal time of a date-only email', async () => {
    const { repos } = await run({ steps: [{ ms: 30 * MIN, emails: [hdfcEmail('m1', MIN, { vpa: 'ravi@okicici', name: 'RAVI KUMAR', receivedMs: 2 * MIN })] }] });
    const saved = await repos.paymentSignals.get(ID);
    expect(saved).toEqual<PaymentSignal>({
      id: ID, source: 'email', app: null, sender: 'HDFC Bank', receivedAt: at(MIN), amount: 20000, payeeUpiId: 'ravi@okicici', payeeName: 'RAVI KUMAR', upiRef: REF,
      bankId: 'hdfc', accountLast4: '4321', mailboxId: 'mb1', messageId: 'm1', status: 'unassigned', entryId: null, pairedId: null,
    });
    expect(JSON.stringify(await repos.paymentSignals.listReceivedBetween(at(-60 * MIN), at(60 * MIN)))).not.toMatch(/authorize|Dear Customer|UPI txn/);
  });
});

// .scratch/bank-email/spec.md, mail sync step 5, and stories 58 and 59: unreadable alerts are
// counted per bank and kept as one masked sample, for the Payment detection screen.
describe('MailSyncService: unreadable alerts are stored', () => {
  const UNREADABLE = 'Your account 4321 has been debited for a UPI txn on 14-12-26.';
  const MASKED = {
    from: 'alerts@hdfcbank.bank.in',
    subject: '❗  You have done a UPI txn. Check details!',
    body: 'Dear Customer,\n\nYour account #### has been debited for a UPI txn on ##-##-##.\n\nIf you did not authorize this transaction, please report it immediately by calling ###########.\n\nWarm Regards,\nHDFC Bank',
  };
  it.each<{ case: string; steps: Step[]; expected: Settings['unreadableEmails'] }>([
    { case: 'none: nothing stored', steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN)] }], expected: {} },
    {
      case: 'one unreadable alert: counted, sample masked',
      steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { sentence: UNREADABLE })] }],
      expected: { hdfc: { count: 1, seen: ['mb1/m1'], sample: MASKED } },
    },
    {
      case: 'a credit and a debit beside it: only the unreadable one counts',
      steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { sentence: UNREADABLE }), hdfcEmail('m2', MIN, { sentence: 'Rs.500.00 is credited to your account **4321 on 14-12-26.' }), hdfcEmail('m3', MIN, { ref: '634800000009' })] }],
      expected: { hdfc: { count: 1, seen: ['mb1/m1'], sample: MASKED } },
    },
    {
      case: 'two Refreshes and a restart: the same alert is counted once',
      steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { sentence: UNREADABLE })] }, { ms: 4 * MIN }, { ms: 5 * MIN, restart: true }],
      expected: { hdfc: { count: 1, seen: ['mb1/m1'], sample: MASKED } },
    },
    {
      case: 'a second unreadable alert later adds to the count',
      steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { sentence: UNREADABLE })] }, { ms: 30 * MIN, emails: [hdfcEmail('m2', 20 * MIN, { sentence: UNREADABLE })] }],
      expected: { hdfc: { count: 2, seen: ['mb1/m1', 'mb1/m2'], sample: MASKED } },
    },
  ])('$case', async ({ steps, expected }) => {
    const { repos } = await run({ steps });
    await expect(repos.settings.get('unreadableEmails')).resolves.toEqual(Object.keys(expected).length ? expected : null);
  });

  it('a parser that throws counts the alert as unreadable, and the Refresh still places the other email', async () => {
    const parse = jest.spyOn(bankEmailParse, 'parseBankEmail');
    const real = parse.getMockImplementation() ?? jest.requireActual<typeof bankEmailParse>('./bank-email-parse').parseBankEmail;
    parse.mockImplementation((bank, email) => {
      if (email.body.includes('BROKEN')) throw new Error(`Cannot read ${email.body}`);
      return real(bank, email);
    });
    try {
      const { repos, results } = await run({ steps: [{ ms: 3 * MIN, emails: [hdfcEmail('m1', MIN, { sentence: 'BROKEN template' }), hdfcEmail('m2', MIN, { vpa: 'ravi@okicici', name: 'RAVI KUMAR' })] }] });
      expect(results[0].fetch.unreadable).toEqual({ hdfc: 1 });
      expect((await repos.settings.get('unreadableEmails'))?.hdfc.count).toBe(1);
      expect((await repos.paymentSignals.get('e-mb1-m2'))?.status).toBe('unassigned');
    } finally {
      parse.mockRestore();
    }
  });
});

// .scratch/bank-email/spec.md, mail sync step 3 and "Finding banks with unknown senders"; SPEC.md
// section 5, what a fetch reads. Regular fetches search only banks with tracked or undecided
// accounts. Once per local day, a discovery searches every supported bank and counts alerts from
// banks bapp cannot read yet, from the sender alone: their bodies are never read.
describe('MailSyncService: daily discovery', () => {
  const HOUR = 60 * MIN;
  /** A UCO Bank debit alert: no profile, so only its sender may be read. */
  const uco = (id: string, ms: number, from = 'UCO Bank <alerts@uco.bank.in>'): MailMessage => ({
    id, from, subject: 'Debit alert: A/c XX1234 debited', body: 'Zqucobody A/c XX1234 debited Rs 50.00', sentAt: at(ms), receivedAt: at(ms),
  });
  /** The default HDFC alert (account 4321), with "debited" in its subject so the count search finds it too. */
  const hdfcDebited = (id: string, ms: number, ref = REF) => ({ ...hdfcEmail(id, ms, { ref }), subject: 'Rs.200.00 debited via UPI' });

  type Day = { ms: number; emails?: MailMessage[]; fetchState?: Settings['mailFetch']; restart?: boolean; ignore?: boolean };

  async function days(steps: Day[]) {
    const clock = movableClock(at(0));
    const mail = new MemoryMailRepository([MAILBOX]);
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    for (const w of WALLETS) await repos.wallets.insert(w, at(0));
    let services = createServices(repos, { clock, ids: sequentialIds() });
    const fetches: { searches: string[]; reads: string[]; senders: string[]; units: number }[] = [];
    for (const step of steps) {
      clock.set(at(step.ms));
      if (step.restart) services = createServices(repos, { clock, ids: sequentialIds() });
      if (step.fetchState) await repos.settings.set('mailFetch', step.fetchState, at(0));
      if (step.ignore) await repos.trackedAccounts.setStates([{ bankId: 'hdfc', last4: '4321', state: 'ignored' }], at(step.ms));
      for (const m of step.emails ?? []) mail.deliver('mb1', m);
      const before = mail.calls.length;
      const { fetch } = await services.mailSync.refresh();
      const calls = mail.calls.slice(before);
      fetches.push({
        // "read <from>" searches supported banks to read them; "count <from>" searches the rest to count them.
        searches: calls.flatMap((c) => (c.kind === 'search' ? [`${c.query.senderDomains?.includes('bank.in') ? 'count' : 'read'} ${c.query.receivedAfter}`] : [])),
        reads: calls.flatMap((c) => (c.kind === 'read' ? [c.messageId] : [])),
        senders: calls.flatMap((c) => (c.kind === 'sender' ? [c.messageId] : [])),
        units: fetch.units,
      });
    }
    return { repos, mail, fetches, unsupported: await repos.settings.get('unsupportedBanks'), state: await repos.settings.get('mailFetch') };
  }

  const ucoStore = (count: number, seen: string[], latestId: string, latestMs: number) => ({
    uco: { name: 'UCO Bank', count, seen, latest: { mailboxId: 'mb1', messageId: latestId, receivedAt: at(latestMs) } },
  });

  it('the first sync is the day\'s discovery: HDFC read, UCO counted from its sender, its body never read', async () => {
    const { fetches, unsupported, state } = await days([{ ms: 3 * MIN, emails: [hdfcDebited('m1', MIN), uco('c1', 2 * MIN)] }]);
    expect(fetches).toEqual([{ searches: [`read ${MONTH_START}`, `count ${MONTH_START}`], reads: ['m1'], senders: ['c1'], units: 2 * SEARCH_UNITS + READ_UNITS + SENDER_UNITS }]);
    expect(unsupported).toEqual(ucoStore(1, ['mb1/c1'], 'c1', 2 * MIN));
    expect(state?.mailboxes.mb1.discoveredAt).toBe(at(3 * MIN));
  });

  it('a regular fetch later that day searches only HDFC, the bank with an undecided account', async () => {
    const { mail, fetches } = await days([{ ms: 3 * MIN, emails: [hdfcDebited('m1', MIN)] }, { ms: 40 * MIN, emails: [uco('c1', 30 * MIN)] }]);
    expect(fetches[1]).toEqual({ searches: [`read ${at(-7 * MIN)}`], reads: [], senders: [], units: SEARCH_UNITS });
    const last = mail.calls.filter((c) => c.kind === 'search').at(-1);
    expect(last?.kind === 'search' && last.query.senders).toEqual(['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net']);
  });

  it('a restart the same day does not run discovery again', async () => {
    const { fetches } = await days([{ ms: 3 * MIN, emails: [hdfcDebited('m1', MIN)] }, { ms: 40 * MIN, restart: true }]);
    expect(fetches[1].searches).toEqual([`read ${at(-7 * MIN)}`]);
  });

  it('the next local day discovers again from 10 minutes before the last discovery, and counts only new alerts', async () => {
    const { fetches, unsupported } = await days([
      { ms: 3 * MIN, emails: [hdfcDebited('m1', MIN), uco('c1', 2 * MIN)] },
      { ms: 2 * HOUR },
      { ms: 24 * HOUR, emails: [uco('c2', 20 * HOUR), hdfcDebited('m2', 21 * HOUR, '634800000002')] },
    ]);
    expect(fetches[1].searches).toEqual([`read ${at(-7 * MIN)}`]);
    // m1 and c1 are inside the window again: m1 was read and c1 counted, so neither is read twice.
    expect(fetches[2]).toEqual({ searches: [`read ${at(-7 * MIN)}`, `count ${at(-7 * MIN)}`], reads: ['m2'], senders: ['c2'], units: 2 * SEARCH_UNITS + READ_UNITS + SENDER_UNITS });
    expect(unsupported).toEqual(ucoStore(2, ['mb1/c1', 'mb1/c2'], 'c2', 20 * HOUR));
  });

  it('every account at HDFC ignored: a regular fetch searches nothing, the next day still discovers', async () => {
    const { fetches } = await days([{ ms: 3 * MIN, emails: [hdfcDebited('m1', MIN)] }, { ms: 40 * MIN, ignore: true }, { ms: 24 * HOUR }]);
    expect(fetches[1]).toEqual({ searches: [], reads: [], senders: [], units: 0 });
    expect(fetches[2].searches).toEqual([`read ${at(-7 * MIN)}`, `count ${at(-7 * MIN)}`]);
  });

  /** Fetch state from yesterday's fetch: HDFC searched until 10:00, discovered yesterday, `units` spent today. */
  const yesterday = (units: number): Settings['mailFetch'] => ({
    mailboxes: { mb1: { lastSuccessAt: at(-30 * MIN), read: {}, minute: null, backoff: null, discoveredAt: at(-24 * HOUR) } },
    day: { key: '2026-12-14', units },
  });

  it.each<{ case: string; units: number; expected: string[] }>([
    { case: 'at 7,499 units today: discovery', units: 7499, expected: [`read ${at(-24 * HOUR - 10 * MIN)}`, `count ${at(-24 * HOUR - 10 * MIN)}`] },
    { case: 'at exactly 75% (7,500 units): regular only, discovery waits for a day under it', units: 7500, expected: [`read ${at(-40 * MIN)}`] },
  ])('$case', async ({ units, expected }) => {
    // No accounts yet: a regular fetch searches every supported bank.
    const { fetches, state } = await days([{ ms: 0, fetchState: yesterday(units) }]);
    expect(fetches[0].searches).toEqual(expected);
    expect(state?.mailboxes.mb1.discoveredAt).toBe(expected.length > 1 ? at(0) : at(-24 * HOUR));
  });

  it('fetch state saved before discovery existed: the first discovery looks back one day', async () => {
    const { mailboxes, day } = yesterday(0);
    const { discoveredAt: _none, ...old } = mailboxes.mb1;
    const { fetches } = await days([{ ms: 0, fetchState: { mailboxes: { mb1: old }, day } }]);
    expect(fetches[0].searches).toEqual([`read ${at(-24 * HOUR)}`, `count ${at(-24 * HOUR)}`]);
  });

  it('never discovered and the fuse holds discovery back all day: ids read that day are kept, so the next day\'s discovery reads none again', async () => {
    const { mailboxes } = yesterday(0);
    const { discoveredAt: _none, ...old } = mailboxes.mb1;
    const { fetches } = await days([
      // Over 75% today: regular fetches only. m1 is read at 10:30.
      { ms: 0, emails: [hdfcDebited('m1', -MIN)], fetchState: { mailboxes: { mb1: old }, day: { key: '2026-12-14', units: 7500 } } },
      { ms: HOUR },
      // The regular window has moved past m1.
      { ms: 2 * HOUR },
      // 00:30 the next local day: the first discovery looks back one day, over m1.
      { ms: 14 * HOUR },
    ]);
    expect(fetches.map((f) => f.reads)).toEqual([['m1'], [], [], []]);
    expect(fetches[3].searches).toEqual([`read ${at(-10 * HOUR)}`, `count ${at(-10 * HOUR)}`]);
  });

  it('an HDFC alert the count search also finds is read once, in full, and not counted', async () => {
    const { fetches, unsupported } = await days([{ ms: 3 * MIN, emails: [hdfcDebited('m1', MIN)] }]);
    expect(fetches[0].reads).toEqual(['m1']);
    expect(fetches[0].senders).toEqual([]);
    expect(unsupported).toBeNull();
  });

  it("a supported bank's other address (an offer from HDFC) is checked, not counted", async () => {
    const { fetches, unsupported } = await days([{ ms: 3 * MIN, emails: [uco('o1', MIN, 'HDFC Bank <emailers@hdfcbank.bank.in>')] }]);
    expect(fetches[0].senders).toEqual(['o1']);
    expect(unsupported).toBeNull();
  });

  it('a known sender of a bank with no profile is counted under that bank', async () => {
    const { unsupported } = await days([{ ms: 3 * MIN, emails: [uco('s1', MIN, 'RBL <alerts@rbl.bank.in>')] }]);
    expect(unsupported).toEqual({ rbl: { name: 'RBL Bank', count: 1, seen: ['mb1/s1'], latest: { mailboxId: 'mb1', messageId: 's1', receivedAt: at(MIN) } } });
  });

  it.each<{ case: string; alerts: number; expected: number }>([
    { case: `exactly ${DISCOVERY.maxSenderChecks} alerts: every one checked`, alerts: DISCOVERY.maxSenderChecks, expected: DISCOVERY.maxSenderChecks },
    { case: `one past ${DISCOVERY.maxSenderChecks}: the newest ${DISCOVERY.maxSenderChecks} checked`, alerts: DISCOVERY.maxSenderChecks + 1, expected: DISCOVERY.maxSenderChecks },
  ])('sender checks per discovery, $case, and the discovery still finishes', async ({ alerts, expected }) => {
    // c0 is the oldest, so the one past the limit leaves c0 unchecked.
    const many = Array.from({ length: alerts }, (_, i) => uco(`c${i}`, MIN + i));
    const { fetches, unsupported, state } = await days([{ ms: 3 * MIN, emails: many }]);
    expect(fetches[0].senders).toHaveLength(expected);
    expect(fetches[0].senders.includes('c0')).toBe(alerts === expected);
    expect(unsupported?.uco.count).toBe(expected);
    expect(state?.mailboxes.mb1.discoveredAt).toBe(at(3 * MIN));
  });

  it('the daily fuse stops the count search: the reads are a successful fetch, the discovery is not stamped and runs the next day', async () => {
    const { fetches, state } = await days([
      { ms: 3 * MIN, emails: [hdfcDebited('m1', MIN), uco('c1', 2 * MIN)], fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 9_990 } } },
      { ms: 24 * HOUR },
    ]);
    // The read search and one read pass the gate (9,990 is under the fuse); the count search does not.
    expect(fetches[0].searches).toEqual([`read ${MONTH_START}`]);
    expect(fetches[1]).toEqual({ searches: [`read ${at(-7 * MIN)}`, `count ${at(-7 * MIN)}`], reads: [], senders: ['c1'], units: 2 * SEARCH_UNITS + SENDER_UNITS });
    expect(state?.mailboxes.mb1).toMatchObject({ lastSuccessAt: at(24 * HOUR), discoveredAt: at(24 * HOUR) });
  });

  it('an email deleted between the count search and its sender check is skipped: the Refresh goes on and counts the rest', async () => {
    const clock = movableClock(at(3 * MIN));
    const mail = new MemoryMailRepository([MAILBOX]);
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    mail.deliver('mb1', uco('c1', MIN));
    mail.deliver('mb1', uco('c2', 2 * MIN));
    const readSender = mail.readSender.bind(mail);
    mail.readSender = async (mailboxId, messageId) => {
      if (messageId === 'c2') throw new MailMessageGoneError();
      return readSender(mailboxId, messageId);
    };
    const result = await createServices(repos, { clock, ids: sequentialIds() }).mailSync.refresh();
    expect(result.paused).toBeNull();
    expect((await repos.settings.get('unsupportedBanks'))?.uco.seen).toEqual(['mb1/c1']);
    expect((await repos.settings.get('mailFetch'))?.mailboxes.mb1.discoveredAt).toBe(at(3 * MIN));
  });

  it(`a sender check of a deleted email still counts toward the ${DISCOVERY.maxSenderChecks} per discovery`, async () => {
    const clock = movableClock(at(3 * MIN));
    const mail = new MemoryMailRepository([MAILBOX]);
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    // c0 is the oldest; the newest is deleted between the count search and its sender check.
    const gone = `c${DISCOVERY.maxSenderChecks}`;
    for (let i = 0; i <= DISCOVERY.maxSenderChecks; i++) mail.deliver('mb1', uco(`c${i}`, MIN + i));
    const asked: string[] = [];
    const readSender = mail.readSender.bind(mail);
    mail.readSender = async (mailboxId, messageId) => {
      asked.push(messageId);
      if (messageId === gone) throw new MailMessageGoneError();
      return readSender(mailboxId, messageId);
    };
    await createServices(repos, { clock, ids: sequentialIds() }).mailSync.refresh();
    expect(asked).toHaveLength(DISCOVERY.maxSenderChecks);
    expect(asked).not.toContain('c0');
    expect((await repos.settings.get('unsupportedBanks'))?.uco.count).toBe(DISCOVERY.maxSenderChecks - 1);
  });

  it('a provider that cannot search by domain: the count search holds known senders only', async () => {
    const clock = movableClock(at(3 * MIN));
    const mail = new MemoryMailRepository([MAILBOX]);
    Object.defineProperty(mail, 'senderDomainSearch', { value: false });
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    mail.deliver('mb1', uco('c1', MIN));
    mail.deliver('mb1', uco('s1', MIN, 'alerts@rbl.bank.in'));
    await createServices(repos, { clock, ids: sequentialIds() }).mailSync.refresh();
    const count = mail.calls.find((c) => c.kind === 'search' && c.query.senderDomains);
    expect(count?.kind === 'search' && count.query.senderDomains).toEqual([]);
    expect(mail.calls.flatMap((c) => (c.kind === 'sender' ? [c.messageId] : []))).toEqual(['s1']);
  });

  // SPEC.md section 5, Gmail domain search: Google does not say what `from:<domain>` matches, so bapp
  // checks a domain match's sender before it opens the email. A looser match costs only sender reads.
  it('a loose domain match from someone else is never opened, and is not checked again', async () => {
    const clock = movableClock(at(3 * MIN));
    const mail = new MemoryMailRepository([MAILBOX]);
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    mail.deliver('mb1', { ...uco('p1', MIN, 'Canara Bank fan <friend@example.com>'), subject: 'UPI transaction' });
    mail.deliver('mb1', { ...uco('u1', MIN), subject: 'UPI txn debited' });
    mail.deliver('mb1', { ...uco('c1', 2 * MIN, 'Canara Bank <x@canarabank.bank.in>'), subject: 'UPI transaction' });
    const search = mail.search.bind(mail);
    // The provider matches any sender for a domain term.
    mail.search = async (mailboxId, query) => {
      const found = await search(mailboxId, query);
      return query.senderDomains?.includes('canarabank.bank.in') ? { ...found, messageIds: ['c1', 'u1', 'p1'], byDomain: ['c1', 'u1', 'p1'] } : found;
    };
    const { mailSync } = createServices(repos, { clock, ids: sequentialIds() });
    await mailSync.refresh();
    const calls = () => mail.calls.flatMap((c) => (c.kind === 'search' ? [] : [`${c.kind} ${c.messageId}`]));
    // u1's sender was read once: the count uses it, with no second call.
    expect(calls()).toEqual(['sender c1', 'read c1', 'sender u1', 'sender p1']);
    expect((await repos.settings.get('unsupportedBanks'))?.uco.count).toBe(1);
    clock.set(at(8 * MIN));
    await mailSync.refresh();
    expect(calls()).toHaveLength(4);
  });

  it('a domain match deleted before its sender check is skipped, and the rest are read', async () => {
    const mail = new MemoryMailRepository([MAILBOX]);
    const repos = { ...memoryRepositories(), mail };
    await repos.settings.set('onboardedAt', CONNECTED, at(0));
    for (const id of ['c1', 'c2']) mail.deliver('mb1', { ...uco(id, MIN, 'Canara Bank <x@canarabank.bank.in>'), subject: 'UPI transaction' });
    const readSender = mail.readSender.bind(mail);
    mail.readSender = async (mailboxId, messageId) => {
      if (messageId === 'c1') throw new MailMessageGoneError();
      return readSender(mailboxId, messageId);
    };
    const { fetch } = await createServices(repos, { clock: movableClock(at(3 * MIN)), ids: sequentialIds() }).mailSync.refresh();
    expect(fetch.read).toBe(1);
    expect(mail.calls.flatMap((c) => (c.kind === 'read' ? [c.messageId] : []))).toEqual(['c2']);
  });

  // SPEC.md section 5, beta banks: an alert that names no account (Canara and ICICI print three
  // digits) leaves no account to search by, so the bank itself is remembered.
  it('a beta bank whose alert named no account is searched between discoveries too', async () => {
    const canara = (id: string, ms: number): MailMessage => ({
      id, from: 'Canara Bank <x@canarabank.bank.in>', subject: 'Transaction alert', sentAt: at(ms), receivedAt: at(ms),
      body: `INR ${id === 'c1' ? '90.00' : '91.00'} has been DEBITED to your account XXX321 on 14/12/2026.`,
    });
    const { fetches, state } = await days([{ ms: 3 * MIN, emails: [hdfcDebited('m1', MIN), canara('c1', 2 * MIN)] }, { ms: 40 * MIN, emails: [canara('c2', 30 * MIN)] }]);
    expect(fetches.map((f) => f.reads)).toEqual([['c1', 'm1'], ['c2']]);
    expect(state?.mailboxes.mb1.unnamedBanks).toEqual(['canara']);
  });
});
