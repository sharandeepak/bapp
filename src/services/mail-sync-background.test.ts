// Ticket 15, background fetching. Runs with TZ=Asia/Kolkata (jest setup): at(0) is 10:30 in India.
// Android is played by the memory background jobs repository: `untilClosed` runs each wake on time,
// as WorkManager would with bapp closed. Only the scan writes entries, never a background fetch.
import { MemoryBackgroundJobsRepository } from '@/repositories/background-jobs/memory';
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryPhoneNotificationsRepository } from '@/repositories/phone-notifications/memory';
import { memoryRepositories } from '@/testing/services';
import type { MailFetchState } from '@/types/fetch';
import type { Entry, Wallet } from '@/types/ledger';
import type { Mailbox, MailMessage } from '@/types/mail';

import { movableClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';

const CONNECTED = '2026-12-01T00:00:00.000Z';
const T0 = Date.parse('2026-12-14T05:00:00.000Z'); // 10:30 in India
const SEC = 1000;
const MIN = 60 * SEC;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const ist = (day: string, hhmm: string) => new Date(Date.parse(`${day}T${hhmm}:00.000+05:30`)).toISOString();
const REF = '634812345678';
const mailbox = (id: string, over: Partial<Mailbox> = {}): Mailbox => ({ id, address: `${id}@example.com`, state: 'connected', connectedAt: CONNECTED, ...over });

const WALLETS: Wallet[] = [
  { id: 'food', name: 'Food', icon: '*', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 100000, unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null },
  { id: 'other', name: 'Other', icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 0, unusedMoney: 'expire', period: 'monthly', isSystem: true, sortOrder: 9, archivedAt: null },
];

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

type Options = { start?: string; mailboxes?: Mailbox[]; entries?: Entry[]; fetchState?: MailFetchState; notifications?: MemoryPhoneNotificationsRepository };

async function setup(over: Options = {}) {
  const clock = movableClock(over.start ?? at(0));
  const mail = new MemoryMailRepository(over.mailboxes ?? [mailbox('mb1')]);
  const backgroundJobs = new MemoryBackgroundJobsRepository();
  const phoneNotifications = over.notifications ?? new MemoryPhoneNotificationsRepository();
  const repos = { ...memoryRepositories(), mail, backgroundJobs, phoneNotifications };
  await repos.settings.set('onboardedAt', CONNECTED, at(0));
  for (const w of WALLETS) await repos.wallets.insert(w, at(0));
  for (const e of over.entries ?? []) await repos.entries.insert(e, at(0));
  if (over.fetchState) await repos.settings.set('mailFetch', over.fetchState, at(0));
  const calls: { kind: 'search' | 'read'; mailboxId: string; at: string }[] = [];
  const search = mail.search.bind(mail);
  const read = mail.read.bind(mail);
  mail.search = (id, query) => (calls.push({ kind: 'search', mailboxId: id, at: clock.now() }), search(id, query));
  mail.read = (id, messageId) => (calls.push({ kind: 'read', mailboxId: id, at: clock.now() }), read(id, messageId));
  /** A new JS process: the services start empty, the settings and repositories stay. */
  const build = () => createServices(repos, { clock, ids: sequentialIds() });
  const services = build();
  // One entry per mailbox fetch: the day's first fetch also runs ticket 19's discovery search.
  const searches = () => [...new Set(calls.filter((c) => c.kind === 'search').map((c) => `${c.mailboxId} ${c.at}`))].map((k) => k.split(' ')[1]);
  const searchCount = () => calls.filter((c) => c.kind === 'search').length;
  return { clock, mail, repos, jobs: backgroundJobs, phoneNotifications, services, build, calls, searches, searchCount };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Keeps bapp open until `until`: runs every follow-up and wait on time, as the foreground hook does. */
async function stayOpen(s: Setup, until: string) {
  for (let next = s.services.mailSync.nextDue(); next !== null && next <= until; next = s.services.mailSync.nextDue()) {
    s.clock.set(next);
    await s.services.mailSync.due();
  }
  s.clock.set(until);
}

/** bapp stays closed until `until`: Android runs each wake on time, each in a new JS process. */
async function untilClosed(s: Setup, until: string, opts: { sameProcess?: boolean } = {}) {
  for (let next = s.jobs.next; next !== null && next <= until; next = s.jobs.next) {
    s.clock.set(next > s.clock.now() ? next : s.clock.now());
    s.jobs.next = null; // WorkManager consumed the wake
    await (opts.sameProcess ? s.services : s.build()).mailSync.background();
  }
  s.clock.set(until);
}

// Spec, fetch triggers: the schedule, 07:00 to 23:00 every 30 minutes, 23:00 to 07:00 every 2 hours.
describe('MailSyncService.background: the schedule', () => {
  it.each<{ case: string; start: string; until: string; expected: string[] }>([
    {
      case: 'closed at 10:30 for 2 hours: 11:00, 11:30, 12:00 and 12:30',
      start: ist('2026-12-14', '10:30'), until: ist('2026-12-14', '12:30'),
      expected: [ist('2026-12-14', '11:00'), ist('2026-12-14', '11:30'), ist('2026-12-14', '12:00'), ist('2026-12-14', '12:30')],
    },
    {
      case: 'closed at 22:10 overnight: 22:40, 23:10, then every 2 hours, then 07:00 and 07:30',
      start: ist('2026-12-14', '22:10'), until: ist('2026-12-15', '07:30'),
      expected: [ist('2026-12-14', '22:40'), ist('2026-12-14', '23:10'), ist('2026-12-15', '01:10'), ist('2026-12-15', '03:10'), ist('2026-12-15', '05:10'), ist('2026-12-15', '07:00'), ist('2026-12-15', '07:30')],
    },
  ])('$case', async ({ start, until, expected }) => {
    const s = await setup({ start });
    await s.services.mailSync.left();
    await untilClosed(s, until);
    expect(s.searches()).toEqual(expected);
  });

  it('two mailboxes (ticket 14): one wake searches both', async () => {
    const s = await setup({ mailboxes: [mailbox('mb1'), mailbox('mb2')] });
    await s.services.mailSync.left();
    await untilClosed(s, at(30 * MIN));
    expect(s.searches()).toEqual([at(30 * MIN), at(30 * MIN)]);
    expect(s.jobs.next).toBe(at(60 * MIN));
  });

  it('Android runs a wake 40 minutes late: one fetch then, and the next 30 minutes after it', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    expect(s.jobs.next).toBe(at(30 * MIN));
    s.clock.set(at(70 * MIN));
    s.jobs.next = null;
    await s.build().mailSync.background();
    expect(s.searches()).toEqual([at(70 * MIN)]);
    expect(s.jobs.next).toBe(at(100 * MIN));
  });

  it('a wake while bapp is open fetches nothing: the foreground triggers run, and leaving sets the next wake', async () => {
    const s = await setup();
    await s.services.mailSync.opened();
    s.clock.set(at(30 * MIN));
    await s.services.mailSync.background();
    expect(s.searches()).toEqual([at(0)]);
    await s.services.mailSync.left();
    expect(s.jobs.next).toBe(at(60 * MIN));
  });

  it('a wake in the same process after bapp left: fetches', async () => {
    const s = await setup();
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    await untilClosed(s, at(30 * MIN), { sameProcess: true });
    expect(s.searches()).toEqual([at(0), at(30 * MIN)]);
  });
});

// Ticket 15: background jobs wake bapp only while a mailbox can be fetched.
describe('MailSyncService: when bapp wakes in the background', () => {
  it.each<{ case: string; mailboxes: Mailbox[]; expected: string | null }>([
    { case: 'a connected mailbox: the next scheduled fetch', mailboxes: [mailbox('mb1')], expected: at(30 * MIN) },
    { case: 'no mailbox: no wake', mailboxes: [], expected: null },
    { case: 'only a disconnected mailbox: no wake until Reconnect', mailboxes: [mailbox('mb1', { state: 'needs-reconnect' })], expected: null },
    { case: 'two mailboxes, one disconnected (ticket 14): the other still wakes bapp', mailboxes: [mailbox('mb1', { state: 'needs-reconnect' }), mailbox('mb2')], expected: at(30 * MIN) },
  ])('$case', async ({ mailboxes, expected }) => {
    const s = await setup({ mailboxes });
    await s.services.mailSync.left();
    expect(s.jobs.next).toBe(expected);
  });

  it('the last mailbox is removed while closed: the next wake cancels the schedule', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    await s.mail.disconnect('mb1');
    await untilClosed(s, at(3 * 60 * MIN));
    expect({ searches: s.searches(), next: s.jobs.next }).toEqual({ searches: [], next: null });
  });

  it('Reset app cancels the wakes', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    await s.services.mailSync.forget();
    expect(s.jobs.next).toBeNull();
  });

  it('a fetch that fails still sets the next wake, then throws', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    s.mail.search = async () => {
      throw new Error('network');
    };
    s.clock.set(at(30 * MIN));
    s.jobs.next = null;
    await expect(s.build().mailSync.background()).rejects.toThrow('network');
    expect(s.jobs.next).toBe(at(60 * MIN));
  });
});

// Ticket 19's daily discovery runs in the first fetch of a local day, whatever the trigger. With
// bapp closed that is the first wake of the day; it stops at 75% of the fuse like the wake itself.
describe('MailSyncService.background: daily discovery', () => {
  const fetched = (discoveredAt: string): MailFetchState => ({ mailboxes: { mb1: { lastSuccessAt: discoveredAt, read: {}, minute: null, backoff: null, discoveredAt } }, day: null });
  it.each<{ case: string; start?: string; until: string; fetchState: MailFetchState; expected: number }>([
    { case: 'discovery ran this morning: each wake searches once', until: at(60 * MIN), fetchState: fetched(ist('2026-12-14', '08:00')), expected: 2 },
    { case: 'last discovery yesterday: the first wake also discovers, the next does not', until: at(60 * MIN), fetchState: fetched(ist('2026-12-13', '22:00')), expected: 3 },
    {
      case: 'overnight: the first wake after local midnight discovers',
      start: ist('2026-12-14', '22:10'), until: ist('2026-12-15', '03:10'), fetchState: fetched(ist('2026-12-14', '08:00')),
      // 22:40, 23:10, then 01:10 (a new local day: discovery, two searches), 03:10.
      expected: 5,
    },
  ])('$case', async ({ start, until, fetchState, expected }) => {
    const s = await setup({ start, fetchState });
    await s.services.mailSync.left();
    await untilClosed(s, until);
    expect(s.searchCount()).toBe(expected);
  });
});

// Spec, fetch triggers: a pending payment's follow-ups at return, +2, +5 and +10 minutes, in the
// foreground or background.
describe('MailSyncService.background: pending-payment follow-ups', () => {
  it.each<{ case: string; entries: Entry[]; leaveAtMs: number; expected: string[] }>([
    { case: 'left at +3 minutes: +5 and +10 run closed, then the schedule', entries: [pendingPayment], leaveAtMs: 3 * MIN, expected: [at(0), at(2 * MIN), at(5 * MIN), at(10 * MIN), at(33 * MIN)] },
    { case: 'left at once: +2, +5 and +10 run closed', entries: [pendingPayment], leaveAtMs: 0, expected: [at(0), at(2 * MIN), at(5 * MIN), at(10 * MIN), at(30 * MIN)] },
    { case: 'nothing pending: only the schedule', entries: [], leaveAtMs: 0, expected: [at(0), at(30 * MIN)] },
  ])('$case', async ({ entries, leaveAtMs, expected }) => {
    const s = await setup({ entries });
    await s.services.mailSync.opened();
    await stayOpen(s, at(leaveAtMs));
    await s.services.mailSync.left();
    await untilClosed(s, at(40 * MIN));
    expect(s.searches()).toEqual(expected);
  });

  it('the payment stops pending before +5 (cancelled): +5 and +10 do not run, the schedule goes on', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    await untilClosed(s, at(3 * MIN));
    await s.repos.entries.softDelete('pay', at(3 * MIN));
    await untilClosed(s, at(40 * MIN));
    expect({ searches: s.searches(), followUps: (await s.services.settings.get('backgroundFetch')).followUps }).toEqual({ searches: [at(0), at(2 * MIN), at(30 * MIN)], followUps: [] });
  });

  it('returning to bapp restarts the follow-ups from the return; the old ones do not run twice', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    await untilClosed(s, at(3 * MIN));
    s.clock.set(at(4 * MIN));
    await s.services.mailSync.opened();
    await stayOpen(s, at(4 * MIN + 3 * MIN));
    await s.services.mailSync.left();
    await untilClosed(s, at(20 * MIN));
    // Closed: +2 ran, +5 and +10 did not, since bapp returned at +4. Open: +4 and +6. Closed again: +9 and +14.
    expect(s.searches()).toEqual([at(0), at(2 * MIN), at(4 * MIN), at(6 * MIN), at(9 * MIN), at(14 * MIN)]);
  });
});

// Spec, fetch policy: scheduled and follow-up fetches respect the 75% fuse and back-off.
describe('MailSyncService.background: fuse and back-off', () => {
  it.each<{ case: string; fetchState: MailFetchState; expected: string[] }>([
    { case: 'fuse at 75%: no scheduled fetch all day', fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 7500 } }, expected: [] },
    { case: 'fuse at 74.99%: one fetch, whose search crosses 75%, then none', fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 7499 } }, expected: [at(30 * MIN)] },
    { case: 'fuse at 70%: every scheduled fetch', fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 7000 } }, expected: [at(30 * MIN), at(60 * MIN)] },
    {
      case: 'back-off until +31 minutes: the 11:00 fetch skips, 11:30 fetches',
      fetchState: { mailboxes: { mb1: { lastSuccessAt: null, read: {}, minute: null, backoff: { step: 11, until: at(31 * MIN) } } }, day: null },
      expected: [at(60 * MIN)],
    },
  ])('$case', async ({ fetchState, expected }) => {
    const s = await setup({ fetchState });
    await s.services.mailSync.left();
    await untilClosed(s, at(60 * MIN));
    expect(s.searches()).toEqual(expected);
  });

  it("discovery's sender checks count toward the fuse: 60 Canara alerts at 70% check 50 senders, then the wakes stop", async () => {
    const s = await setup({ fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 7000 } } });
    for (let i = 0; i < 60; i += 1) {
      s.mail.deliver('mb1', { id: `c${i}`, from: 'Canara Bank <alerts@canarabank.bank.in>', subject: 'Your account is debited', body: 'Rs.10 debited', sentAt: at(-(i + 1) * MIN), receivedAt: at(-(i + 1) * MIN) });
    }
    await s.services.mailSync.left();
    await untilClosed(s, at(90 * MIN));
    const senderChecks = s.mail.calls.filter((c) => c.kind === 'sender').length;
    const state = await s.services.settings.get('mailFetch');
    // 7,000 + two searches (10) + 50 sender checks (1,000) = 8,010: over 75%, so 11:30 and 12:00 skip.
    expect({ senderChecks, units: state.day?.units, searches: s.searches() }).toEqual({ senderChecks: 50, units: 8010, searches: [at(30 * MIN)] });
  });

  it('fuse at 75% with a pending payment: no follow-up runs closed', async () => {
    const s = await setup({ entries: [pendingPayment], fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 7500 } } });
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    await untilClosed(s, at(20 * MIN));
    expect(s.searches()).toEqual([at(0)]);
  });

  it('a rate limit backs off: the next wake asks again once it ends', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    s.mail.rateLimit(1);
    await untilClosed(s, at(60 * MIN));
    expect(s.searches()).toEqual([at(30 * MIN), at(60 * MIN)]);
    expect((await s.services.settings.get('mailFetch')).mailboxes.mb1.backoff).toBeNull();
  });
});

// Ticket 08 follow-up 4: a paced first sync goes on in the background.
describe('MailSyncService.background: pace', () => {
  it('a first sync of 60 alerts reads 50 at 11:00 and the other 10 at 11:01', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    await s.services.mailSync.left();
    await untilClosed(s, at(32 * MIN));
    const reads = s.calls.filter((c) => c.kind === 'read');
    expect({ reads: reads.length, first: reads.filter((c) => c.at === at(30 * MIN)).length, searches: s.searches() }).toEqual({ reads: 60, first: 50, searches: [at(30 * MIN), at(31 * MIN)] });
    expect(s.jobs.next).toBe(at(60 * MIN));
  });

  it('a pace wait left in the foreground goes on in the background', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    expect(s.jobs.next).toBe(at(MIN));
    await untilClosed(s, at(2 * MIN));
    expect({ reads: s.calls.filter((c) => c.kind === 'read').length, searches: s.searches() }).toEqual({ reads: 60, searches: [at(0), at(MIN)] });
  });
});

// Spec, mail sync: mail sync never writes entries. A background fetch only queues; the next scan,
// in a later process, writes them.
describe('MailSyncService.background: only queues', () => {
  it('a debit found closed confirms the pending payment only at the next scan', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.left();
    s.mail.deliver('mb1', hdfcEmail('m1', MIN));
    await untilClosed(s, at(30 * MIN));
    expect((await s.repos.entries.get('pay'))?.status).toBe('pending');
    await s.build().sms.scanAndMatch();
    expect((await s.repos.entries.get('pay'))?.status).toBe('confirmed');
  });
});

// Ticket 13 follow-up: bapp never shows UI from the background. A mailbox that loses consent there
// posts the notification only when the permission was already granted; it never asks.
describe('MailSyncService.background: lost consent', () => {
  it.each<{ case: string; permission: 'undetermined' | 'granted' | 'denied' | 'unavailable'; expected: { requests: number; posted: string[] } }>([
    { case: 'permission never asked: nothing posted, no prompt', permission: 'undetermined', expected: { requests: 0, posted: [] } },
    { case: 'permission denied: nothing posted', permission: 'denied', expected: { requests: 0, posted: [] } },
    { case: 'notifications unavailable: nothing posted', permission: 'unavailable', expected: { requests: 0, posted: [] } },
    { case: 'permission granted: one notification', permission: 'granted', expected: { requests: 0, posted: ['mailbox:mb1'] } },
  ])('$case', async ({ permission, expected }) => {
    const notifications = new MemoryPhoneNotificationsRepository(permission);
    const s = await setup({ notifications });
    await s.services.mailSync.left();
    s.mail.loseConsent('mb1');
    await untilClosed(s, at(90 * MIN));
    expect({ requests: notifications.requests, posted: notifications.posted }).toEqual(expected);
    expect(s.jobs.next).toBeNull();
  });
});

/** Holds every search until `release()`: the search is counted when it starts. */
function holdSearches(s: Setup) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const search = s.mail.search;
  s.mail.search = async (id, query) => {
    const result = search(id, query);
    await gate;
    return result;
  };
  return release;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// Ticket 15: a warm process, where the screens and a wake share one services instance. Leaving,
// returning and a wake can overlap; no follow-up, wait or wake is lost.
describe('MailSyncService: overlapping leave, return and wake', () => {
  it('bapp opens and leaves while a wake fetches: the follow-ups it hands over still run', async () => {
    // Today's discovery already ran: the wake runs one search, so its time is the wake's.
    const fetchState: MailFetchState = { mailboxes: { mb1: { lastSuccessAt: at(-60 * MIN), read: {}, minute: null, backoff: null, discoveredAt: at(-60 * MIN) } }, day: null };
    const s = await setup({ entries: [pendingPayment], fetchState });
    await s.services.mailSync.left();
    s.clock.set(at(30 * MIN));
    s.jobs.next = null;
    const release = holdSearches(s);
    const wake = s.services.mailSync.background();
    await settle();
    s.clock.set(at(31 * MIN));
    const opening = s.services.mailSync.opened();
    await settle();
    await s.services.mailSync.left();
    release();
    await Promise.all([wake, opening]);
    await untilClosed(s, at(45 * MIN));
    // The wake at +30. The return at +31 is inside its merge gap. Then the return's +2, +5 and +10 run closed.
    expect(s.searches()).toEqual([at(30 * MIN), at(33 * MIN), at(36 * MIN), at(41 * MIN)]);
  });

  it('a fetch started in the foreground hits the pace after bapp left: the background goes on with it', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    const release = holdSearches(s);
    const opening = s.services.mailSync.opened();
    await settle();
    await s.services.mailSync.left();
    release();
    await opening;
    expect(s.jobs.next).toBe(at(MIN));
    await untilClosed(s, at(2 * MIN));
    expect(s.calls.filter((c) => c.kind === 'read').length).toBe(60);
  });

  it('a wake that fails before it fetches still holds the next wake, never one in the past', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    expect(s.jobs.next).toBe(at(2 * MIN));
    s.clock.set(at(2 * MIN));
    s.jobs.next = null;
    s.repos.entries.listPending = async () => {
      throw new Error('database is locked');
    };
    await expect(s.build().mailSync.background()).rejects.toThrow('database is locked');
    expect(s.jobs.next).toBe(at(5 * MIN));
  });

  it('a wake that cannot read what the wakes hold: throws, and the schedule alone still wakes bapp', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    s.clock.set(at(30 * MIN));
    s.jobs.next = null;
    const get = s.repos.settings.get.bind(s.repos.settings);
    s.repos.settings.get = async (key) => {
      if (key === 'backgroundFetch') throw new Error('database is locked');
      return get(key);
    };
    await expect(s.build().mailSync.background()).rejects.toThrow('database is locked');
    expect({ searches: s.searches(), next: s.jobs.next }).toEqual({ searches: [], next: at(60 * MIN) });
  });

  it('Reset app during a wake: no wake and no background work left after it', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    s.clock.set(at(2 * MIN));
    s.jobs.next = null;
    const release = holdSearches(s);
    const wake = s.services.mailSync.background();
    await settle();
    const opening = s.services.mailSync.opened();
    const resetting = s.services.data.reset();
    await settle();
    release();
    await Promise.all([wake, opening, resetting]);
    expect({ next: s.jobs.next, state: await s.services.settings.get('backgroundFetch') }).toEqual({ next: null, state: { followUps: [], waits: {}, nextScheduleAt: null } });
  });

  it('bapp returns while a wake fetches and that fetch hits the pace: the foreground goes on with it', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    await s.services.mailSync.left();
    s.clock.set(at(30 * MIN));
    s.jobs.next = null;
    const release = holdSearches(s);
    const wake = s.services.mailSync.background();
    await settle();
    const opening = s.services.mailSync.opened();
    await settle();
    release();
    await Promise.all([wake, opening]);
    expect({ due: s.services.mailSync.nextDue(), waits: (await s.services.settings.get('backgroundFetch')).waits }).toEqual({ due: at(31 * MIN), waits: {} });
  });
});

// Ticket 15: the queue is a setting. A fetch whose debits could not be queued keeps their emails
// unread, so the next fetch reads and queues them again.
describe('MailSyncService: queueing fails', () => {
  it('the push fails: the fetch throws, and the next fetch queues the debit', async () => {
    const s = await setup();
    s.mail.deliver('mb1', hdfcEmail('m1', MIN));
    s.clock.set(at(2 * MIN));
    const set = s.repos.settings.set.bind(s.repos.settings);
    let failures = 1;
    s.repos.settings.set = async (key, value, now) => {
      if (key === 'emailQueue' && failures-- > 0) throw new Error('database is full');
      return set(key, value, now);
    };
    await expect(s.services.mailSync.fetch('refresh')).rejects.toThrow('database is full');
    expect(await s.services.settings.get('emailQueue')).toEqual([]);
    s.clock.set(at(3 * MIN));
    const second = await s.services.mailSync.fetch('refresh');
    expect({ read: second.read, queued: (await s.services.settings.get('emailQueue')).map((q) => q.signal.id) }).toEqual({ read: 1, queued: ['e-mb1-m1'] });
  });
});
