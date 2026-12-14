import { WALLETS } from '@/repositories/entries/contract';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { Entry } from '@/types/ledger';
import { NO_ORIGIN, type PaymentSignal, type InboxSms } from '@/types/payments';
import type { Settings } from '@/types/settings';

import { fixedClock } from './clock';
import type { AppEvent } from './events';
import { sequentialIds } from './ids';
import { createServices } from './index';

const T0 = '2026-12-20T04:30:00.000Z'; // payment started
const ONBOARDED = '2026-12-01T00:00:00.000Z';
const REF = '612345678901';

function hold(id: string, over: Partial<Entry> = {}): Entry {
  return {
    id, walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12',
    occurredAt: T0, resolvedAt: null, source: 'qr', verification: null,
    merchantUpiId: 'tea@okaxis', merchantName: 'Sharma Tea', merchantMcc: '5812', upiRef: null, smsId: null, note: null,
    overspend: false, ...over,
  };
}

/** HDFC format with the payee UPI ID and reference. */
function inbox(id: string, over: { at?: string; amount?: string; upi?: string; ref?: string; sender?: string } = {}): InboxSms {
  const { at = '2026-12-20T04:31:00.000Z', amount = '200.00', upi = 'tea@okaxis', ref = REF, sender = 'AX-HDFCBK' } = over;
  return { id, sender, receivedAt: at, body: `Rs.${amount} debited from a/c **1234 on 20-12-26 to VPA ${upi}(UPI Ref No ${ref}). Not you? Call 18002586161` };
}

function savedSms(id: string, over: Partial<PaymentSignal> = {}): PaymentSignal {
  return {
    id, receivedAt: '2026-12-20T04:31:00.000Z', sender: 'AX-HDFCBK', amount: 20000,
    payeeUpiId: 'tea@okaxis', payeeName: null, upiRef: REF, status: 'unassigned', entryId: null,
    source: 'sms', app: null, pairedId: null, ...NO_ORIGIN, ...over,
  };
}

type Setup = {
  now?: string;
  permission?: PermissionState;
  settings?: Partial<Settings>;
  entries?: Entry[];
  inbox?: InboxSms[];
  saved?: PaymentSignal[];
};

async function setup(s: Setup = {}) {
  const now = s.now ?? '2026-12-20T04:32:00.000Z';
  const smsInbox = new MemorySmsInboxRepository(s.permission ?? 'granted');
  const repos = { ...memoryRepositories(), smsInbox };
  const services = createServices(repos, { clock: fixedClock(now), ids: sequentialIds() });
  const settings: Partial<Settings> = { smsEnabled: true, onboardedAt: ONBOARDED, ...s.settings };
  for (const [key, value] of Object.entries(settings)) await repos.settings.set(key as keyof Settings, value as never, now);
  for (const w of WALLETS) await repos.wallets.insert(w, now);
  for (const e of s.entries ?? []) await repos.entries.insert(e, now);
  for (const b of s.saved ?? []) await repos.paymentSignals.insert(b, now);
  for (const m of s.inbox ?? []) smsInbox.simulate(m);
  const events: AppEvent[] = [];
  // A sample SMS names an account, so a scan also emits `accounts-changed`; tracked-accounts.test.ts covers it.
  services.events.subscribe((e) => e.type !== 'accounts-changed' && events.push(e));
  return { now, repos, services, events, smsInbox };
}

const NOW = '2026-12-20T04:32:00.000Z';
const smsConfirmed = (id: string, smsId: string, ref = REF) =>
  hold(id, { status: 'confirmed', verification: 'sms', upiRef: ref, smsId, resolvedAt: NOW });

// SPEC.md section 5, when it runs: which SMS are read, and when reading is skipped.
describe('SmsService.scanAndMatch reading', () => {
  it.each<{ case: string; setup: Setup; read: boolean; unassigned: string[]; lastSmsScanAt: string | null }>([
    {
      case: 'first run reads from onboardedAt',
      setup: { inbox: [inbox('before', { at: '2026-11-30T23:59:59.999Z', ref: '600000000001' }), inbox('after', { at: ONBOARDED, ref: '600000000002' })] },
      read: true, unassigned: ['after'], lastSmsScanAt: NOW,
    },
    {
      case: 'later runs read from lastSmsScanAt minus 2 minutes',
      setup: {
        settings: { lastSmsScanAt: '2026-12-20T04:20:00.000Z' },
        inbox: [inbox('old', { at: '2026-12-20T04:17:59.999Z', ref: '600000000001' }), inbox('overlap', { at: '2026-12-20T04:18:00.000Z', ref: '600000000002' })],
      },
      read: true, unassigned: ['overlap'], lastSmsScanAt: NOW,
    },
    {
      case: 'SMS setting off: nothing is read and the scan time stays',
      setup: { settings: { smsEnabled: false }, inbox: [inbox('s1')] },
      read: false, unassigned: [], lastSmsScanAt: null,
    },
    {
      case: 'permission denied: nothing is read',
      setup: { permission: 'denied', inbox: [inbox('s1')] },
      read: false, unassigned: [], lastSmsScanAt: null,
    },
    {
      case: 'SMS unavailable (web, Expo Go): nothing is read',
      setup: { permission: 'unavailable', inbox: [inbox('s1')] },
      read: false, unassigned: [], lastSmsScanAt: null,
    },
    {
      case: 'not onboarded and never scanned: nothing is read',
      setup: { settings: { onboardedAt: null }, inbox: [inbox('s1')] },
      read: false, unassigned: [], lastSmsScanAt: null,
    },
    {
      case: 'personal number and credit SMS are not saved',
      setup: {
        inbox: [
          inbox('personal', { sender: '+919876543210' }),
          { id: 'credit', sender: 'AX-HDFCBK', receivedAt: '2026-12-20T04:31:00.000Z', body: 'Rs.500.00 credited to a/c XX1234 from VPA friend@oksbi (UPI 612345678908)' },
        ],
      },
      read: true, unassigned: [], lastSmsScanAt: NOW,
    },
  ])('$case', async ({ setup: s, read, unassigned, lastSmsScanAt }) => {
    const { services, repos } = await setup(s);
    const result = await services.sms.scanAndMatch();
    expect(result.read).toBe(read);
    expect((await repos.paymentSignals.listByStatus('unassigned')).map((b) => b.id)).toEqual(unassigned);
    expect(await repos.settings.get('lastSmsScanAt')).toBe(lastSmsScanAt);
  });
});

// SPEC.md section 5, matching and outcomes; section 12, two pending, late SMS, same SMS twice.
describe('SmsService.scanAndMatch outcomes', () => {
  it.each<{
    case: string;
    setup: Setup;
    entries: Record<string, Partial<Entry> | null>;
    sms: Record<string, Pick<PaymentSignal, 'status' | 'entryId'> | null>;
    confirmed: string[];
    autoConfirmed: string[];
    events: AppEvent['type'][];
  }>([
    {
      case: 'SMS matches: confirmed with verification sms, reference and SMS id',
      setup: { entries: [hold('p1')], inbox: [inbox('s1')] },
      entries: { p1: smsConfirmed('p1', 's1') },
      sms: { s1: { status: 'matched', entryId: 'p1' } },
      confirmed: ['p1'], autoConfirmed: [],
      events: ['entries-changed', 'payment-confirmed'],
    },
    {
      case: 'debit SMS with no pending payment is saved for review',
      setup: { inbox: [inbox('s1')] },
      entries: {},
      sms: { s1: { status: 'unassigned', entryId: null } },
      confirmed: [], autoConfirmed: [],
      events: ['review-changed'],
    },
    {
      case: 'two pending, same amount, SMS without UPI ID: oldest first, the second waits',
      setup: {
        entries: [hold('p1'), hold('p2', { occurredAt: '2026-12-20T04:30:30.000Z' })],
        inbox: [{ id: 's1', sender: 'AX-HDFCBK', receivedAt: '2026-12-20T04:31:00.000Z', body: `Sent Rs.200.00\nFrom HDFC Bank A/C *1234\nTo SHARMA TEA STALL\nOn 20/12/26\nRef ${REF}\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808` }],
      },
      entries: { p1: smsConfirmed('p1', 's1'), p2: hold('p2', { occurredAt: '2026-12-20T04:30:30.000Z' }) },
      sms: { s1: { status: 'matched', entryId: 'p1' } },
      confirmed: ['p1'], autoConfirmed: [],
      events: ['entries-changed', 'payment-confirmed'],
    },
    {
      case: 'same SMS read twice is skipped by id',
      setup: { entries: [hold('p1')], inbox: [inbox('s1')], saved: [savedSms('s1')] },
      entries: { p1: hold('p1') },
      sms: { s1: { status: 'unassigned', entryId: null } },
      confirmed: [], autoConfirmed: [],
      events: [],
    },
    {
      case: 'same SMS under another id is skipped by UPI reference',
      setup: { entries: [hold('p1')], inbox: [inbox('s2')], saved: [savedSms('s1')] },
      entries: { p1: hold('p1') },
      sms: { s2: null },
      confirmed: [], autoConfirmed: [],
      events: [],
    },
    {
      case: 'rule 4: reference already on another entry is skipped and nothing is written',
      setup: { entries: [hold('p1'), hold('m1', { status: 'confirmed', verification: 'manual', source: 'manual', upiRef: REF, occurredAt: '2026-12-19T04:30:00.000Z' })], inbox: [inbox('s1')] },
      entries: { p1: hold('p1') },
      sms: { s1: null },
      confirmed: [], autoConfirmed: [],
      events: [],
    },
    {
      case: 'no match within 30 minutes: auto-confirmed, no toast event',
      setup: { now: '2026-12-20T05:00:00.000Z', entries: [hold('p1')] },
      entries: { p1: hold('p1', { status: 'confirmed', verification: 'auto', resolvedAt: '2026-12-20T05:00:00.000Z' }) },
      sms: {},
      confirmed: [], autoConfirmed: ['p1'],
      events: ['entries-changed'],
    },
    {
      case: 'auto-confirm still runs when SMS reading is off',
      setup: { now: '2026-12-20T05:00:00.000Z', settings: { smsEnabled: false }, entries: [hold('p1')], inbox: [inbox('s1')] },
      entries: { p1: hold('p1', { status: 'confirmed', verification: 'auto', resolvedAt: '2026-12-20T05:00:00.000Z' }) },
      sms: { s1: null },
      confirmed: [], autoConfirmed: ['p1'],
      events: ['entries-changed'],
    },
    {
      case: 'app closed for a day: the waiting SMS matches before auto-confirm',
      setup: { now: '2026-12-21T09:00:00.000Z', entries: [hold('p1')], inbox: [inbox('s1')] },
      entries: { p1: hold('p1', { status: 'confirmed', verification: 'sms', upiRef: REF, smsId: 's1', resolvedAt: '2026-12-21T09:00:00.000Z' }) },
      sms: { s1: { status: 'matched', entryId: 'p1' } },
      confirmed: ['p1'], autoConfirmed: [],
      events: ['entries-changed', 'payment-confirmed'],
    },
    {
      case: 'late SMS that fits an auto-confirmed payment upgrades it to sms, no toast',
      setup: {
        now: '2026-12-20T06:00:00.000Z',
        settings: { lastSmsScanAt: '2026-12-20T04:40:00.000Z' },
        entries: [hold('a1', { status: 'confirmed', verification: 'auto', resolvedAt: '2026-12-20T05:00:00.000Z' })],
        inbox: [inbox('s1', { at: '2026-12-20T04:50:00.000Z' })],
      },
      entries: { a1: hold('a1', { status: 'confirmed', verification: 'sms', upiRef: REF, smsId: 's1', resolvedAt: '2026-12-20T05:00:00.000Z' }) },
      sms: { s1: { status: 'matched', entryId: 'a1' } },
      confirmed: [], autoConfirmed: [],
      events: ['entries-changed'],
    },
    {
      case: 'late SMS that fits a payment you marked as paid upgrades it to sms, no toast',
      setup: {
        now: '2026-12-20T06:00:00.000Z',
        settings: { lastSmsScanAt: '2026-12-20T04:40:00.000Z' },
        entries: [hold('m1', { status: 'confirmed', verification: 'manual', resolvedAt: '2026-12-20T04:35:00.000Z' })],
        inbox: [inbox('s1', { at: '2026-12-20T04:50:00.000Z' })],
      },
      entries: { m1: hold('m1', { status: 'confirmed', verification: 'sms', upiRef: REF, smsId: 's1', resolvedAt: '2026-12-20T04:35:00.000Z' }) },
      sms: { s1: { status: 'matched', entryId: 'm1' } },
      confirmed: [], autoConfirmed: [],
      events: ['entries-changed'],
    },
    {
      case: 'late SMS that fits nothing goes to review',
      setup: {
        now: '2026-12-20T06:00:00.000Z',
        settings: { lastSmsScanAt: '2026-12-20T04:40:00.000Z' },
        entries: [hold('a1', { status: 'confirmed', verification: 'auto', resolvedAt: '2026-12-20T05:00:00.000Z' })],
        inbox: [inbox('s1', { at: '2026-12-20T04:50:00.000Z', upi: 'coffee@okaxis' })],
      },
      entries: { a1: hold('a1', { status: 'confirmed', verification: 'auto', resolvedAt: '2026-12-20T05:00:00.000Z' }) },
      sms: { s1: { status: 'unassigned', entryId: null } },
      confirmed: [], autoConfirmed: [],
      events: ['review-changed'],
    },
    {
      case: 'same SMS id and a copy under another id in one read: both skipped, nothing written',
      setup: { entries: [hold('p1')], inbox: [inbox('s1'), inbox('s2', { at: '2026-12-20T04:31:05.000Z' })], saved: [savedSms('s1')] },
      entries: { p1: hold('p1') },
      sms: { s1: { status: 'unassigned', entryId: null }, s2: null },
      confirmed: [], autoConfirmed: [],
      events: [],
    },
    {
      case: 'nothing pending and nothing new: no events',
      setup: {},
      entries: {},
      sms: {},
      confirmed: [], autoConfirmed: [],
      events: [],
    },
  ])('$case', async ({ setup: s, entries, sms, confirmed, autoConfirmed, events: expectedEvents }) => {
    const { services, repos, events } = await setup(s);
    const result = await services.sms.scanAndMatch();
    for (const [id, expected] of Object.entries(entries)) expect(await repos.entries.get(id)).toEqual(expected);
    for (const [id, expected] of Object.entries(sms)) {
      const row = await repos.paymentSignals.get(id);
      expect(row && { status: row.status, entryId: row.entryId }).toEqual(expected);
    }
    expect(result.confirmed.map((e) => e.id)).toEqual(confirmed);
    expect(result.autoConfirmed.map((e) => e.id)).toEqual(autoConfirmed);
    expect(events.map((e) => e.type)).toEqual(expectedEvents);
  });

  it('payment-confirmed carries the confirmed entry and entries-changed its wallet', async () => {
    const { services, events } = await setup({ entries: [hold('p1')], inbox: [inbox('s1')] });
    await services.sms.scanAndMatch();
    expect(events).toEqual([
      { type: 'entries-changed', walletIds: ['food'] },
      { type: 'payment-confirmed', entry: smsConfirmed('p1', 's1') },
    ]);
  });

  it('overlapping scans run one after another, so one SMS confirms once', async () => {
    const { services, events } = await setup({ entries: [hold('p1')], inbox: [inbox('s1')] });
    const [a, b] = await Promise.all([services.sms.scanAndMatch(), services.sms.scanAndMatch()]);
    expect([...a.confirmed, ...b.confirmed].map((e) => e.id)).toEqual(['p1']);
    expect(events.filter((e) => e.type === 'payment-confirmed')).toHaveLength(1);
  });
});

// Architecture review bug 1: the scan reads pending payments, then waits on the SMS inbox. A
// payment you cancel in that gap stays cancelled: neither auto-confirm nor an SMS confirms it. A
// payment you mark as paid in that gap is not auto-confirmed, and its SMS raises it to `sms`
// (SPEC.md section 12, SMS after marked as paid), never a second entry.
describe('SmsService.scanAndMatch with a status change during the scan', () => {
  it.each<{
    case: string;
    setup: Setup;
    during: 'cancel' | 'paid';
    entry: Pick<Entry, 'status' | 'verification'>;
    confirmed: string[];
    upgraded: string[];
    autoConfirmed: string[];
    sms: Record<string, Pick<PaymentSignal, 'status' | 'entryId'>>;
  }>([
    {
      case: 'payment past 30 minutes cancelled mid-scan is not auto-confirmed',
      setup: { now: '2026-12-20T05:01:00.000Z', entries: [hold('p1')] },
      during: 'cancel', entry: { status: 'cancelled', verification: null },
      confirmed: [], upgraded: [], autoConfirmed: [], sms: {},
    },
    {
      case: 'payment cancelled mid-scan is not confirmed by its SMS, which goes to To review',
      setup: { entries: [hold('p1')], inbox: [inbox('s1')] },
      during: 'cancel', entry: { status: 'cancelled', verification: null },
      confirmed: [], upgraded: [], autoConfirmed: [], sms: { s1: { status: 'unassigned', entryId: null } },
    },
    {
      case: 'payment past 30 minutes marked paid mid-scan stays manual, not auto',
      setup: { now: '2026-12-20T05:01:00.000Z', entries: [hold('p1')] },
      during: 'paid', entry: { status: 'confirmed', verification: 'manual' },
      confirmed: [], upgraded: [], autoConfirmed: [], sms: {},
    },
    {
      case: 'payment marked paid mid-scan: its SMS raises it to sms, no second entry',
      setup: { entries: [hold('p1')], inbox: [inbox('s1')] },
      during: 'paid', entry: { status: 'confirmed', verification: 'sms' },
      confirmed: [], upgraded: ['p1'], autoConfirmed: [], sms: { s1: { status: 'matched', entryId: 'p1' } },
    },
  ])('$case', async ({ setup: s, during, entry, confirmed, upgraded, autoConfirmed, sms }) => {
    const { repos, services, smsInbox } = await setup(s);
    const read = smsInbox.readSince.bind(smsInbox);
    smsInbox.readSince = async (iso) => {
      await (during === 'cancel' ? services.ledger.cancelPending('p1') : services.ledger.markPaid('p1'));
      return read(iso);
    };
    const result = await services.sms.scanAndMatch();
    expect(await repos.entries.get('p1')).toMatchObject(entry);
    expect((await repos.entries.list({ direction: 'out', limit: 50 })).items.map((e) => e.id)).toEqual(['p1']);
    expect(result.confirmed.map((e) => e.id)).toEqual(confirmed);
    expect(result.upgraded.map((e) => e.id)).toEqual(upgraded);
    expect(result.autoConfirmed.map((e) => e.id)).toEqual(autoConfirmed);
    for (const [id, expected] of Object.entries(sms)) expect(await repos.paymentSignals.get(id)).toMatchObject(expected);
  });
});

// Speed rule: the app polls every 5 s while a payment is pending, and each poll re-reads the last
// 2 minutes. Only signals not saved before load the signals and debits around them, and no query
// runs per signal or wallet the planner already has.
describe('SmsService.scanAndMatch loads', () => {
  const notif = (over: Partial<PaymentSignal>) => savedSms('n-1', { source: 'notification', app: 'gpay', sender: 'GPay', amount: 50000, payeeUpiId: null, upiRef: null, ...over });
  const added = hold('p9', { status: 'confirmed', verification: 'notification', source: 'notification', amount: 50000, merchantUpiId: null, resolvedAt: T0 });
  it.each<{ case: string; setup: Setup; memory?: boolean; nearby: number; linked: number; debits: number; entryReads: number; walletReads: number }>([
    {
      case: 'a read of repeats only loads no saved signals or debits',
      setup: { entries: [hold('p1')], inbox: [inbox('s1')], saved: [savedSms('s1')] },
      nearby: 0, linked: 0, debits: 0, entryReads: 0, walletReads: 0,
    },
    {
      case: 'a fresh signal loads the signals and debits around it once',
      setup: { inbox: [inbox('s1')] },
      nearby: 1, linked: 0, debits: 1, entryReads: 0, walletReads: 0,
    },
    {
      case: 'a signal placed by memory reads no wallet by id',
      setup: { inbox: [inbox('s1')] }, memory: true,
      nearby: 1, linked: 0, debits: 1, entryReads: 0, walletReads: 0,
    },
    {
      // Ticket 11: a paired signal may still take a third source, so its entry is read too.
      case: 'a saved signal already paired is read for its entry once, with its linked signals in one call',
      setup: { entries: [added], inbox: [inbox('s1')], saved: [notif({ status: 'assigned', entryId: 'p9', pairedId: 's0' })] },
      nearby: 1, linked: 1, debits: 1, entryReads: 1, walletReads: 0,
    },
    {
      case: 'an unpaired saved signal nearby is read for its entry once',
      setup: { entries: [added], inbox: [inbox('s1')], saved: [notif({ status: 'assigned', entryId: 'p9' })] },
      nearby: 1, linked: 1, debits: 1, entryReads: 1, walletReads: 0,
    },
  ])('$case', async ({ setup: s, memory, nearby, linked, debits, entryReads, walletReads }) => {
    const { services, repos } = await setup(s);
    if (memory) await repos.merchants.upsert({ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' }, NOW);
    const spies = {
      nearby: jest.spyOn(repos.paymentSignals, 'listReceivedBetween'),
      linked: jest.spyOn(repos.paymentSignals, 'listLinked'),
      debits: jest.spyOn(repos.entries, 'list'),
      entryReads: jest.spyOn(repos.entries, 'get'),
      walletReads: jest.spyOn(repos.wallets, 'get'),
    };
    const result = await services.sms.scanAndMatch();
    if (memory) expect(result.added.map((e) => e.walletId)).toEqual(['food']);
    expect({
      nearby: spies.nearby.mock.calls.length,
      linked: spies.linked.mock.calls.length,
      debits: spies.debits.mock.calls.length,
      entryReads: spies.entryReads.mock.calls.length,
      walletReads: spies.walletReads.mock.calls.length,
    }).toEqual({ nearby, linked, debits, entryReads, walletReads });
  });
});

// SPEC.md section 5, when it runs: polling continues while a payment is pending.
describe('SmsService.hasPending', () => {
  it.each<{ case: string; entries: Entry[]; expected: boolean }>([
    { case: 'a pending debit means polling continues', entries: [hold('p1')], expected: true },
    { case: 'no pending debit stops polling', entries: [hold('p1', { status: 'confirmed' })], expected: false },
  ])('hasPending: $case', async ({ entries, expected }) => {
    const { services } = await setup({ entries });
    await expect(services.sms.hasPending()).resolves.toBe(expected);
  });
});
