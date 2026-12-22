// Runs with TZ=Asia/Kolkata (jest setup): local midnight is 18:30 UTC.
import { MemoryMailRepository, READ_UNITS, SEARCH_UNITS } from '@/repositories/mail/memory';
import { memoryRepositories } from '@/testing/services';
import type { Entry, Wallet } from '@/types/ledger';
import type { MailFetchState } from '@/types/fetch';
import type { Mailbox, MailMessage } from '@/types/mail';

import { movableClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { BACKGROUND_NOTE } from './mail-status-view';

const CONNECTED = '2026-12-01T00:00:00.000Z';
/** Ticket 09: a mailbox's first sync searches from the start of the budget month (1 December, India time). */
const MONTH_START = '2026-11-30T18:30:00.000Z';
const T0 = Date.parse('2026-12-14T05:00:00.000Z'); // 10:30 in India
const SEC = 1000;
const MIN = 60 * SEC;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const MIDNIGHT = '2026-12-14T18:30:00.000Z';
const REF = '634812345678';
const mailbox = (id: string): Mailbox => ({ id, address: `${id}@example.com`, state: 'connected', connectedAt: CONNECTED });

const WALLETS: Wallet[] = [
  { id: 'food', name: 'Food', icon: '*', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 100000, unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null },
  { id: 'other', name: 'Other', icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 0, unusedMoney: 'expire', period: 'monthly', isSystem: true, sortOrder: 9, archivedAt: null },
];

const BETA = 'SBI, Bank of Baroda, Union Bank, PNB, Canara Bank, Kotak, Axis Bank, Indian Bank, ICICI Bank, Bank of India, IDFC FIRST, IndusInd, YES Bank, Federal Bank';
/** An HDFC UPI debit alert for ₹200 to Sharma Tea Stall, sent and received `ms` after T0. */
function hdfcEmail(id: string, ms: number, ref = REF): MailMessage {
  return {
    id, from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: '❗  You have done a UPI txn. Check details!',
    body: `Dear Customer,\n\nRs.200.00 has been debited from account 4321 to VPA sharmatea@ybl SHARMA TEA STALL on 14-12-26. Your UPI transaction reference number is ${ref}.\n\nWarm Regards,\nHDFC Bank`,
    sentAt: at(ms), receivedAt: at(ms),
  };
}

const pendingPayment: Entry = {
  id: 'pay', walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12', occurredAt: at(-MIN), resolvedAt: null,
  source: 'qr', verification: null, merchantUpiId: 'sharmatea@ybl', merchantName: 'Sharma Tea Stall', merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false,
};

/**
 * Services on memory repositories with a moving clock. Every search and read is recorded with the
 * clock time it ran at, so rows can check when bapp asked the mailbox for what.
 */
async function setup(over: { mailboxes?: Mailbox[]; entries?: Entry[]; fetchState?: MailFetchState; authorizeMs?: number } = {}) {
  const clock = movableClock(at(0));
  const mail = new MemoryMailRepository(over.mailboxes ?? [mailbox('mb1')]);
  const repos = { ...memoryRepositories(), mail };
  await repos.settings.set('onboardedAt', CONNECTED, at(0));
  for (const w of WALLETS) await repos.wallets.insert(w, at(0));
  for (const e of over.entries ?? []) await repos.entries.insert(e, at(0));
  if (over.fetchState) await repos.settings.set('mailFetch', over.fetchState, at(0));
  const calls: { kind: 'search' | 'read'; mailboxId: string; at: string }[] = [];
  const search = mail.search.bind(mail);
  const read = mail.read.bind(mail);
  // Only the searches that read banks: a first sync's count search (ticket 19) is checked in mail-sync.test.ts.
  mail.search = (id, query) => (query.senderDomains?.includes('bank.in') ? null : calls.push({ kind: 'search', mailboxId: id, at: clock.now() }), search(id, query));
  mail.read = (id, messageId) => (calls.push({ kind: 'read', mailboxId: id, at: clock.now() }), read(id, messageId));
  if (over.authorizeMs) {
    // Authorizing takes a network round trip on the phone: the clock moves on while it runs.
    const authorize = mail.authorize.bind(mail);
    const ms = over.authorizeMs;
    mail.authorize = (id) => (clock.advance(ms), authorize(id));
  }
  const build = () => createServices(repos, { clock, ids: sequentialIds() });
  const services = build();
  const searches = () => calls.filter((c) => c.kind === 'search').map((c) => c.at);
  return { clock, mail, repos, services, build, calls, searches };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Keeps bapp open from now until `untilMs`: runs every follow-up and wait on time, as the foreground hook does. */
async function stayOpen(s: Setup, untilMs: number) {
  for (let next = s.services.mailSync.nextDue(); next !== null && Date.parse(next) <= T0 + untilMs; next = s.services.mailSync.nextDue()) {
    s.clock.set(next);
    await s.services.mailSync.due();
  }
  s.clock.set(at(untilMs));
}

// Spec, fetch triggers: app open fetches only when the last successful fetch is over 10 minutes old.
describe('MailSyncService.opened: app open', () => {
  it.each<{ case: string; opens: number[]; fetchState?: MailFetchState; expected: string[] }>([
    { case: 'opened five times in 3 minutes: one fetch', opens: [0, 30 * SEC, MIN, 2 * MIN, 3 * MIN], expected: [at(0)] },
    {
      case: 'opened five times in 3 minutes, last fetch 5 minutes before: no fetch',
      opens: [0, 30 * SEC, MIN, 2 * MIN, 3 * MIN], fetchState: { mailboxes: { mb1: { lastSuccessAt: at(-5 * MIN), read: {}, minute: null, backoff: null } }, day: null },
      expected: [],
    },
    { case: 'opened again exactly 10 minutes later: no fetch', opens: [0, 10 * MIN], expected: [at(0)] },
    { case: 'opened again 10:01 later: a second fetch', opens: [0, 10 * MIN + SEC], expected: [at(0), at(10 * MIN + SEC)] },
  ])('$case', async ({ opens, fetchState, expected }) => {
    const s = await setup({ fetchState });
    for (const ms of opens) {
      s.clock.set(at(ms));
      await s.services.mailSync.opened();
      s.services.mailSync.left();
    }
    expect(s.searches()).toEqual(expected);
  });
});

// Spec, fetch triggers: a return to bapp with a pending payment fetches at return, +2, +5 and +10
// minutes while bapp is open.
describe('MailSyncService: pending-payment follow-ups', () => {
  it.each<{ case: string; entries: Entry[]; emailAtMs?: number; leaveAtMs?: number; fetchState?: MailFetchState; authorizeMs?: number; expected: { searches: string[]; status: string } }>([
    {
      case: 'the payment stays pending: return, +2, +5 and +10 minutes',
      entries: [pendingPayment],
      expected: { searches: [at(0), at(2 * MIN), at(5 * MIN), at(10 * MIN)], status: 'pending' },
    },
    {
      case: 'authorizing takes 300 ms: every follow-up still fetches',
      entries: [pendingPayment], authorizeMs: 300,
      expected: { searches: [at(300), at(2 * MIN + 300), at(5 * MIN + 300), at(10 * MIN + 300)], status: 'pending' },
    },
    {
      case: 'the +2 fetch finds the email: confirmed, no more follow-ups',
      entries: [pendingPayment], emailAtMs: 90 * SEC,
      expected: { searches: [at(0), at(2 * MIN)], status: 'confirmed' },
    },
    {
      case: 'bapp leaves at +3 minutes: no +5 or +10 fetch',
      entries: [pendingPayment], leaveAtMs: 3 * MIN,
      expected: { searches: [at(0), at(2 * MIN)], status: 'pending' },
    },
    {
      case: 'no pending payment: only the app-open fetch',
      entries: [],
      expected: { searches: [at(0)], status: 'none' },
    },
    {
      case: 'fuse at 75%: follow-ups stop, app open still fetches once',
      entries: [pendingPayment], fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 7500 } },
      expected: { searches: [at(0)], status: 'pending' },
    },
  ])('$case', async ({ entries, emailAtMs, leaveAtMs, fetchState, authorizeMs, expected }) => {
    const s = await setup({ entries, fetchState, authorizeMs });
    await s.services.mailSync.opened();
    if (emailAtMs !== undefined) {
      await stayOpen(s, emailAtMs);
      s.mail.deliver('mb1', hdfcEmail('m1', emailAtMs));
    }
    if (leaveAtMs !== undefined) {
      await stayOpen(s, leaveAtMs);
      s.services.mailSync.left();
    }
    await stayOpen(s, 30 * MIN);
    expect({ searches: s.searches(), status: (await s.repos.entries.get('pay'))?.status ?? 'none' }).toEqual(expected);
  });
});

// Spec, fetch policy: the daily fuse and back-off, through Refresh.
describe('MailSyncService.refresh: fuse and back-off', () => {
  it('a spent fuse skips Refresh until local midnight, then it fetches', async () => {
    const s = await setup({ fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 10_000 } } });
    const first = await s.services.mailSync.refresh();
    expect(first.paused).toBe('Paused: daily limit reached, resumes at midnight');
    s.clock.set('2026-12-14T18:29:59.000Z');
    await s.services.mailSync.refresh();
    expect(s.searches()).toEqual([]);
    s.clock.set(MIDNIGHT);
    const after = await s.services.mailSync.refresh();
    expect(after.paused).toBeNull();
    expect(s.searches()).toEqual([MIDNIGHT]);
  });

  it('rate limits back off 1 s, then 2 s; no fetch during back-off; a success clears it', async () => {
    const s = await setup();
    s.mail.rateLimit(2);
    const limited = await s.services.mailSync.refresh();
    expect(limited.paused).toBe('Paused: Gmail asked bapp to slow down');
    s.clock.set(at(SEC - 1));
    await s.services.mailSync.refresh();
    s.clock.set(at(SEC));
    await s.services.mailSync.refresh(); // second rate limit: 2 s from here
    s.clock.set(at(3 * SEC - 1));
    await s.services.mailSync.refresh();
    s.clock.set(at(3 * SEC));
    const ok = await s.services.mailSync.refresh();
    expect(ok.paused).toBeNull();
    expect(s.searches()).toEqual([at(0), at(SEC), at(3 * SEC)]);
    expect((await s.services.settings.get('mailFetch')).mailboxes.mb1.backoff).toBeNull();
  });

  it('Refresh 30 s after an app-open fetch fetches again: it ignores the merge gap', async () => {
    const s = await setup();
    await s.services.mailSync.opened();
    s.clock.set(at(30 * SEC));
    const result = await s.services.mailSync.refresh();
    expect(result.paused).toBeNull();
    expect(s.searches()).toEqual([at(0), at(30 * SEC)]);
  });

  it('one mailbox backing off and the other fetched: Refresh is not paused', async () => {
    const s = await setup({
      mailboxes: [mailbox('mb1'), mailbox('mb2')],
      fetchState: { mailboxes: { mb1: { lastSuccessAt: null, read: {}, minute: null, backoff: { step: 1, until: at(SEC) } } }, day: null },
    });
    const result = await s.services.mailSync.refresh();
    expect(result.paused).toBeNull();
    expect(result.fetch.skipped).toEqual({ mb1: 'backoff' });
    expect(s.calls.map((c) => `${c.kind} ${c.mailboxId}`)).toEqual(['search mb2']);
  });

  it('a rate limit in one mailbox does not stop the other', async () => {
    const s = await setup({ mailboxes: [mailbox('mb1'), mailbox('mb2')] });
    s.mail.deliver('mb2', hdfcEmail('m1', -MIN));
    s.mail.rateLimit(1);
    await s.services.mailSync.refresh();
    expect(s.calls.map((c) => `${c.kind} ${c.mailboxId}`)).toEqual(['search mb1', 'search mb2', 'read mb2']);
  });
});

// Spec, mail sync steps 3, 4 and 10: the search window, read ids and units are kept on the device.
describe('MailSyncService: fetch state', () => {
  it('survives a restart: the next search starts 10 minutes before the last fetch and skips ids read', async () => {
    const s = await setup();
    s.mail.deliver('mb1', hdfcEmail('m1', -MIN));
    await s.services.mailSync.refresh();
    s.clock.set(at(40 * MIN));
    await s.build().mailSync.refresh();
    expect(s.calls.map((c) => `${c.kind} ${c.at}`)).toEqual([`search ${at(0)}`, `read ${at(0)}`, `search ${at(40 * MIN)}`]);
    expect(s.mail.calls.filter((c) => c.kind === 'search' && !c.query.senderDomains?.includes('bank.in')).map((c) => (c.kind === 'search' ? c.query.receivedAfter : ''))).toEqual([MONTH_START, at(-10 * MIN)]);
  });

  it('clock moved back an hour: the search starts 10 minutes before now, not before the last fetch ahead of it', async () => {
    // Discovered today already, so this fetch is a regular one.
    const s = await setup({ fetchState: { mailboxes: { mb1: { lastSuccessAt: at(60 * MIN), read: {}, minute: null, backoff: null, discoveredAt: at(-MIN) } }, day: null } });
    s.mail.deliver('mb1', hdfcEmail('m1', -MIN));
    await s.services.mailSync.refresh();
    expect(s.mail.calls.map((c) => (c.kind === 'search' ? `search ${c.query.receivedAfter}` : `read ${c.messageId}`))).toEqual([`search ${at(-10 * MIN)}`, 'read m1']);
    expect((await s.services.settings.get('mailFetch')).mailboxes.mb1.lastSuccessAt).toBe(at(0));
  });

  it('records units per mailbox and per day, and the last successful fetch', async () => {
    const s = await setup();
    s.mail.deliver('mb1', hdfcEmail('m1', -MIN));
    await s.services.mailSync.refresh();
    const state = await s.services.settings.get('mailFetch');
    // The read search, the read, and the first sync's count search.
    expect(state.day).toEqual({ key: '2026-12-14', units: 2 * SEARCH_UNITS + READ_UNITS });
    expect(state.mailboxes.mb1).toMatchObject({ lastSuccessAt: at(0), minute: { start: at(0), units: 2 * SEARCH_UNITS + READ_UNITS }, backoff: null });
  });

  it('a fetch that fails partway counts the units spent before the failure, and is not a successful fetch', async () => {
    const s = await setup();
    s.mail.deliver('mb1', hdfcEmail('m1', -MIN));
    const read = s.mail.read;
    s.mail.read = async (id, messageId) => {
      await read(id, messageId);
      throw new Error('network');
    };
    await expect(s.services.mailSync.refresh()).rejects.toThrow('network');
    const state = await s.services.settings.get('mailFetch');
    expect(state.day?.units).toBe(SEARCH_UNITS);
    expect(state.mailboxes.mb1.lastSuccessAt).toBeNull();
  });

  it('reaching the daily fuse stops a fetch before its next read', async () => {
    const s = await setup({ fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 9_990 } } });
    for (let i = 0; i < 3; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    const result = await s.services.mailSync.refresh();
    expect(s.calls.map((c) => c.kind)).toEqual(['search', 'read']);
    expect(result.fetch.skipped).toEqual({ mb1: 'fuse' });
    expect((await s.services.settings.get('mailFetch')).mailboxes.mb1.lastSuccessAt).toBeNull();
  });

  it('a first sync of 60 alerts is paced: about 3,000 units in the first minute, the rest the next', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    await s.services.mailSync.opened();
    expect(s.services.mailSync.nextDue()).toBe(at(MIN));
    await stayOpen(s, 30 * MIN);
    const reads = s.calls.filter((c) => c.kind === 'read');
    expect(reads.length).toBe(60);
    expect(reads.filter((c) => c.at === at(0)).length).toBe(50);
    expect(s.searches()).toEqual([at(0), at(MIN)]);
    expect((await s.services.settings.get('mailFetch')).mailboxes.mb1.lastSuccessAt).toBe(at(MIN));
  });
});

// SPEC.md section 8, Payment detection: the Bank email rows and the paused reason, after real fetches.
describe('MailSyncService.status', () => {
  it.each<{ case: string; act: (s: Setup) => Promise<void>; expected: unknown }>([
    { case: 'never fetched', act: async () => undefined, expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Not fetched yet', disconnected: false }], paused: null, canConnect: true, connectLabel: 'Add Gmail account', supportedBanks: ['HDFC Bank'], supportedBanksText: 'HDFC Bank', betaBanksText: BETA, connectedAddresses: ['mb1@example.com'], reconnectId: null, reconnectAddress: null, connectedText: 'Connected: mb1@example.com', addAnotherLabel: 'Add Gmail account', connectHint: `Read-only. Supported: HDFC Bank. In beta: ${BETA}`, backgroundNote: BACKGROUND_NOTE } },
    {
      case: 'Refresh, then 12 minutes later',
      act: async (s) => {
        await s.services.mailSync.refresh();
        s.clock.set(at(12 * MIN));
      },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Last fetched 12 min ago', disconnected: false }], paused: null, canConnect: true, connectLabel: 'Add Gmail account', supportedBanks: ['HDFC Bank'], supportedBanksText: 'HDFC Bank', betaBanksText: BETA, connectedAddresses: ['mb1@example.com'], reconnectId: null, reconnectAddress: null, connectedText: 'Connected: mb1@example.com', addAnotherLabel: 'Add Gmail account', connectHint: `Read-only. Supported: HDFC Bank. In beta: ${BETA}`, backgroundNote: BACKGROUND_NOTE },
    },
    {
      case: 'Gmail rate-limits the Refresh',
      act: async (s) => {
        s.mail.rateLimit(1);
        await s.services.mailSync.refresh();
      },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Not fetched yet', disconnected: false }], paused: 'Paused: Gmail asked bapp to slow down', canConnect: true, connectLabel: 'Add Gmail account', supportedBanks: ['HDFC Bank'], supportedBanksText: 'HDFC Bank', betaBanksText: BETA, connectedAddresses: ['mb1@example.com'], reconnectId: null, reconnectAddress: null, connectedText: 'Connected: mb1@example.com', addAnotherLabel: 'Add Gmail account', connectHint: `Read-only. Supported: HDFC Bank. In beta: ${BETA}`, backgroundNote: BACKGROUND_NOTE },
    },
    {
      case: 'a Refresh that reaches the daily fuse',
      act: async (s) => {
        await s.repos.settings.set('mailFetch', { mailboxes: {}, day: { key: '2026-12-14', units: 9_990 } }, at(0));
        s.mail.deliver('mb1', hdfcEmail('m1', -MIN));
        await s.services.mailSync.refresh();
      },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Last fetched just now', disconnected: false }], paused: 'Paused: daily limit reached, resumes at midnight', canConnect: true, connectLabel: 'Add Gmail account', supportedBanks: ['HDFC Bank'], supportedBanksText: 'HDFC Bank', betaBanksText: BETA, connectedAddresses: ['mb1@example.com'], reconnectId: null, reconnectAddress: null, connectedText: 'Connected: mb1@example.com', addAnotherLabel: 'Add Gmail account', connectHint: `Read-only. Supported: HDFC Bank. In beta: ${BETA}`, backgroundNote: BACKGROUND_NOTE },
    },
  ])('$case', async ({ act, expected }) => {
    const s = await setup();
    await act(s);
    await expect(s.services.mailSync.status()).resolves.toEqual(expected);
  });
});

// The foreground hook keeps one timer at nextDue(); subscribeDue tells it when that time moves.
describe('MailSyncService.subscribeDue', () => {
  it.each<{ case: string; entries: Entry[]; act: (s: Setup) => Promise<void> | void; expected: { calls: number; nextDue: string | null } }>([
    { case: 'return with a pending payment: told, next at +2', entries: [pendingPayment], act: (s) => s.services.mailSync.opened(), expected: { calls: 2, nextDue: at(2 * MIN) } },
    { case: 'return with nothing pending: told, nothing next', entries: [], act: (s) => s.services.mailSync.opened(), expected: { calls: 2, nextDue: null } },
    {
      case: 'leaving stops the follow-ups: told, nothing next',
      entries: [pendingPayment],
      act: async (s) => {
        await s.services.mailSync.opened();
        s.services.mailSync.left();
      },
      expected: { calls: 3, nextDue: null },
    },
  ])('$case', async ({ entries, act, expected }) => {
    const s = await setup({ entries });
    let calls = 0;
    s.services.mailSync.subscribeDue(() => (calls += 1));
    await act(s);
    expect({ calls, nextDue: s.services.mailSync.nextDue() }).toEqual(expected);
  });

  it('after unsubscribing, the listener is not called', async () => {
    const s = await setup({ entries: [pendingPayment] });
    let calls = 0;
    const unsubscribe = s.services.mailSync.subscribeDue(() => (calls += 1));
    unsubscribe();
    await s.services.mailSync.opened();
    s.services.mailSync.left();
    expect(calls).toBe(0);
  });
});
