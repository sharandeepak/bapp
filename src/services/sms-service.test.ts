import { WALLETS } from '@/repositories/entries/contract';
import type { SmsInboxRepository } from '@/repositories/sms-inbox';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { Entry } from '@/types/ledger';
import type { BankSms, InboxSms } from '@/types/payments';
import type { Settings } from '@/types/settings';

import { fixedClock } from './clock';
import type { AppEvent } from './events';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { SmsNotInReviewError, SmsSimulatorUnavailableError, WalletUnavailableError } from './sms-service';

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

function savedSms(id: string, over: Partial<BankSms> = {}): BankSms {
  return {
    id, receivedAt: '2026-12-20T04:31:00.000Z', sender: 'AX-HDFCBK', amount: 20000,
    payeeUpiId: 'tea@okaxis', payeeName: null, upiRef: REF, status: 'unassigned', entryId: null,
    source: 'sms', app: null, pairedId: null, ...over,
  };
}

type Setup = {
  now?: string;
  permission?: PermissionState;
  settings?: Partial<Settings>;
  entries?: Entry[];
  inbox?: InboxSms[];
  saved?: BankSms[];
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
  for (const b of s.saved ?? []) await repos.bankSms.insert(b, now);
  for (const m of s.inbox ?? []) smsInbox.simulate(m);
  const events: AppEvent[] = [];
  services.events.subscribe((e) => events.push(e));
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
    expect((await repos.bankSms.listByStatus('unassigned')).map((b) => b.id)).toEqual(unassigned);
    expect(await repos.settings.get('lastSmsScanAt')).toBe(lastSmsScanAt);
  });
});

// SPEC.md section 5, matching and outcomes; section 12, two pending, late SMS, same SMS twice.
describe('SmsService.scanAndMatch outcomes', () => {
  it.each<{
    case: string;
    setup: Setup;
    entries: Record<string, Partial<Entry> | null>;
    sms: Record<string, Pick<BankSms, 'status' | 'entryId'> | null>;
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
      const row = await repos.bankSms.get(id);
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
    sms: Record<string, Pick<BankSms, 'status' | 'entryId'>>;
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
    for (const [id, expected] of Object.entries(sms)) expect(await repos.bankSms.get(id)).toMatchObject(expected);
  });
});

// SPEC.md F3: To review list, badge, assign and ignore.
describe('SmsService review', () => {
  const unassigned = [
    savedSms('old', { receivedAt: '2026-12-19T04:31:00.000Z', upiRef: '600000000001' }),
    savedSms('new', { upiRef: '600000000002', payeeName: 'SHARMA TEA' }),
    savedSms('done', { upiRef: '600000000003', status: 'ignored' }),
  ];

  it('listUnassigned is newest first and reviewCount counts them', async () => {
    const { services } = await setup({ saved: unassigned });
    expect((await services.sms.listUnassigned()).map((s) => s.id)).toEqual(['new', 'old']);
    await expect(services.sms.reviewCount()).resolves.toBe(2);
  });

  it.each<{ case: string; walletId: string; entries: Entry[]; expected: Partial<Entry> }>([
    {
      case: 'assign creates a confirmed sms debit in the wallet',
      walletId: 'food', entries: [],
      expected: { overspend: true },
    },
    {
      case: 'assign within the balance is not an overspend',
      walletId: 'food',
      entries: [hold('credit', { kind: 'credit', status: 'confirmed', amount: 100000, source: 'cycle', merchantUpiId: null, merchantName: null, merchantMcc: null, occurredAt: '2026-12-01T00:00:00.000Z' })],
      expected: { overspend: false },
    },
  ])('$case', async ({ walletId, entries, expected }) => {
    const { services, repos, events } = await setup({ saved: unassigned, entries });
    const entry = await services.sms.assign('new', walletId);
    const full: Entry = {
      id: 'id-1', walletId, kind: 'debit', status: 'confirmed', amount: 20000, periodKey: '2026-12',
      occurredAt: '2026-12-20T04:31:00.000Z', resolvedAt: NOW, source: 'sms', verification: 'sms',
      merchantUpiId: 'tea@okaxis', merchantName: 'SHARMA TEA', merchantMcc: null, upiRef: '600000000002', smsId: 'new',
      note: null, overspend: false, ...expected,
    };
    expect(entry).toEqual(full);
    expect(await repos.entries.get('id-1')).toEqual(full);
    expect(await repos.bankSms.get('new')).toMatchObject({ status: 'assigned', entryId: 'id-1' });
    await expect(services.sms.reviewCount()).resolves.toBe(1);
    expect(events).toEqual([{ type: 'entries-changed', walletIds: [walletId] }, { type: 'review-changed' }]);
  });

  it('assign to Other with no monthly amount is not an overspend', async () => {
    const { services, repos } = await setup({ saved: unassigned });
    await repos.wallets.insert({ ...WALLETS[0], id: 'other', name: 'Other', isSystem: true, monthlyAmount: 0 }, NOW);
    await expect(services.sms.assign('new', 'other')).resolves.toMatchObject({ walletId: 'other', overspend: false });
  });

  it.each<{ case: string; smsId: string; walletId: string; error: new (id: string) => Error }>([
    { case: 'assign of a missing SMS throws', smsId: 'nope', walletId: 'food', error: SmsNotInReviewError },
    { case: 'assign of an ignored SMS throws', smsId: 'done', walletId: 'food', error: SmsNotInReviewError },
    { case: 'assign to a missing wallet throws', smsId: 'new', walletId: 'nope', error: WalletUnavailableError },
    { case: 'assign to an archived wallet throws', smsId: 'new', walletId: 'archived', error: WalletUnavailableError },
  ])('$case', async ({ smsId, walletId, error }) => {
    const { services, repos, events } = await setup({ saved: unassigned });
    await repos.wallets.insert({ ...WALLETS[0], id: 'archived', archivedAt: NOW }, NOW);
    await expect(services.sms.assign(smsId, walletId)).rejects.toThrow(error);
    expect(await repos.entries.get('id-1')).toBeNull();
    expect(events).toEqual([]);
  });

  it.each<{ case: string; smsId: string; error: (new (id: string) => Error) | null; count: number }>([
    { case: 'ignore hides the SMS from review', smsId: 'new', error: null, count: 1 },
    { case: 'ignore of an ignored SMS throws', smsId: 'done', error: SmsNotInReviewError, count: 2 },
    { case: 'ignore of a missing SMS throws', smsId: 'nope', error: SmsNotInReviewError, count: 2 },
  ])('$case', async ({ smsId, error, count }) => {
    const { services, events } = await setup({ saved: unassigned });
    if (error) await expect(services.sms.ignore(smsId)).rejects.toThrow(error);
    else await services.sms.ignore(smsId);
    await expect(services.sms.reviewCount()).resolves.toBe(count);
    expect(events).toEqual(error ? [] : [{ type: 'review-changed' }]);
  });
});

// SPEC.md section 5, where it works: the web "Simulate bank SMS" panel feeds the matcher.
describe('SmsService simulate', () => {
  it.each<{ case: string; entry: Entry; expected: Partial<Entry> }>([
    { case: 'payment with a UPI ID is confirmed by its sample SMS', entry: hold('p1'), expected: { status: 'confirmed', verification: 'sms', smsId: 'sim-id-1' } },
    { case: 'payment without a UPI ID is confirmed by its sample SMS', entry: hold('p1', { merchantUpiId: null }), expected: { status: 'confirmed', verification: 'sms', smsId: 'sim-id-1' } },
    { case: 'odd paise survive the sample', entry: hold('p1', { amount: 12345 }), expected: { status: 'confirmed', verification: 'sms', amount: 12345 } },
    { case: 'lakhs with grouping survive the sample', entry: hold('p1', { amount: 1_23_456_78 }), expected: { status: 'confirmed', verification: 'sms', amount: 1_23_456_78 } },
  ])('$case', async ({ entry, expected }) => {
    // SMS reading is off and unavailable, as on web: the simulator still reaches the matcher.
    const { services, repos, events } = await setup({ permission: 'unavailable', settings: { smsEnabled: false }, entries: [entry] });
    const result = await services.sms.simulatePayment('p1');
    expect(result.confirmed.map((e) => e.id)).toEqual(['p1']);
    expect(await repos.entries.get('p1')).toMatchObject(expected);
    expect(events.map((e) => e.type)).toEqual(['entries-changed', 'payment-confirmed']);
  });

  it.each<{ case: string; entries: Entry[]; entryId: string }>([
    { case: 'missing payment', entries: [], entryId: 'p1' },
    { case: 'payment no longer pending', entries: [hold('p1', { status: 'confirmed' })], entryId: 'p1' },
  ])('sampleDebitSms throws for a $case', async ({ entries, entryId }) => {
    const { services } = await setup({ entries });
    await expect(services.sms.sampleDebitSms(entryId)).rejects.toThrow(/no longer waiting/);
  });

  it('sample SMS parses back to the payment', async () => {
    const { services } = await setup({ entries: [hold('p1')] });
    await expect(services.sms.sampleDebitSms('p1')).resolves.toMatchObject({ id: 'sim-id-1', sender: 'AX-HDFCBK', receivedAt: NOW });
  });

  it('a reader without simulate throws', async () => {
    const card = new MemorySmsInboxRepository();
    const smsInbox: SmsInboxRepository = {
      permission: async () => 'granted' as const, requestPermission: async () => 'granted' as const, readSince: async () => [],
      cardAccess: () => card.cardAccess(), requestCardAccess: () => card.requestCardAccess(), publishCardState: (s) => card.publishCardState(s),
      listCardChoices: () => card.listCardChoices(), removeCardChoices: (ids) => card.removeCardChoices(ids),
    };
    const services = createServices({ ...memoryRepositories(), smsInbox }, { clock: fixedClock(NOW), ids: sequentialIds() });
    expect(services.sms.canSimulate()).toBe(false);
    await expect(services.sms.simulate(inbox('s1'))).rejects.toThrow(SmsSimulatorUnavailableError);
  });
});

// SPEC.md section 10: READ_SMS permission, and the "Read bank SMS" setting it turns on.
describe('SmsService permission', () => {
  it.each<{ case: string; permission: PermissionState; smsEnabled: boolean }>([
    { case: 'granted turns SMS reading on', permission: 'granted', smsEnabled: true },
    { case: 'denied leaves it off', permission: 'denied', smsEnabled: false },
    { case: 'unavailable leaves it off', permission: 'unavailable', smsEnabled: false },
  ])('$case', async ({ permission, smsEnabled }) => {
    const { services, repos } = await setup({ permission, settings: { smsEnabled: false } });
    await expect(services.sms.requestPermission()).resolves.toBe(permission);
    await expect(services.sms.permission()).resolves.toBe(permission);
    expect(await repos.settings.get('smsEnabled')).toBe(smsEnabled);
  });

  it.each<{ case: string; entries: Entry[]; expected: boolean }>([
    { case: 'a pending debit means polling continues', entries: [hold('p1')], expected: true },
    { case: 'no pending debit stops polling', entries: [hold('p1', { status: 'confirmed' })], expected: false },
  ])('hasPending: $case', async ({ entries, expected }) => {
    const { services } = await setup({ entries });
    await expect(services.sms.hasPending()).resolves.toBe(expected);
  });
});
