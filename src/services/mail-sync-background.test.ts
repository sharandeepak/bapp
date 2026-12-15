// Ticket 15, background fetching, and its follow-up (ADR 0002): a repeating background job runs the
// schedule, 30 minutes by day and 2 hours at night, whether or not the last wake's JS started. Runs
// with TZ=Asia/Kolkata (jest setup): at(0) is 10:30 in India. Android is played by
// `src/testing/background.ts`: `untilClosed` runs each wake on time, as WorkManager would with bapp
// closed. Only the scan writes entries, never a background fetch.
import { MemoryBackgroundJobsRepository } from '@/repositories/background-jobs/memory';
import { MemoryBackgroundLogRepository } from '@/repositories/background-log/memory';
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryPhoneNotificationsRepository } from '@/repositories/phone-notifications/memory';
import { playAndroid } from '@/testing/background';
import { memoryRepositories } from '@/testing/services';
import type { BackgroundLogEvent } from '@/types/background-log';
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
  const backgroundJobs = new MemoryBackgroundJobsRepository(() => clock.now());
  const backgroundLog = new MemoryBackgroundLogRepository();
  const phoneNotifications = over.notifications ?? new MemoryPhoneNotificationsRepository();
  const repos = { ...memoryRepositories(), mail, backgroundJobs, backgroundLog, phoneNotifications };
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
  const android = playAndroid(backgroundJobs, clock, build);
  const events = () => backgroundLog.lines.map((l) => l.event);
  return { clock, mail, repos, jobs: backgroundJobs, log: backgroundLog, events, android, phoneNotifications, services, build, calls, searches, searchCount };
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
  await s.android.until(until, opts.sameProcess ? { sameProcess: s.services } : {});
}

// Spec, fetch triggers: the schedule, 07:00 to 23:00 every 30 minutes, 23:00 to 07:00 every 2 hours,
// run by the repeating background job. The job counts each interval from the end of its last run.
describe('MailSyncService.background: the schedule', () => {
  it.each<{ case: string; start: string; until: string; expected: { searches: string[]; intervals: number[] } }>([
    {
      case: 'closed at 10:30 for 2 hours: 11:00, 11:30, 12:00 and 12:30',
      start: ist('2026-12-14', '10:30'), until: ist('2026-12-14', '12:30'),
      expected: { searches: [ist('2026-12-14', '11:00'), ist('2026-12-14', '11:30'), ist('2026-12-14', '12:00'), ist('2026-12-14', '12:30')], intervals: [30 * MIN] },
    },
    {
      case: 'closed at 22:10 overnight: 22:40, 23:10 switches to 2 hours, 05:10 ends the night at 07:00, then 30 minutes',
      start: ist('2026-12-14', '22:10'), until: ist('2026-12-15', '07:30'),
      expected: {
        searches: [ist('2026-12-14', '22:40'), ist('2026-12-14', '23:10'), ist('2026-12-15', '01:10'), ist('2026-12-15', '03:10'), ist('2026-12-15', '05:10'), ist('2026-12-15', '07:00'), ist('2026-12-15', '07:30')],
        intervals: [30 * MIN, 120 * MIN, 110 * MIN, 30 * MIN],
      },
    },
    {
      // Without the shorter last interval the 05:20 run would run next at 07:20, and one at 06:50 at 08:50.
      case: 'closed at 22:20 overnight: the 05:20 run holds 100 minutes, so the day starts at 07:00',
      start: ist('2026-12-14', '22:20'), until: ist('2026-12-15', '07:00'),
      expected: {
        searches: [ist('2026-12-14', '22:50'), ist('2026-12-14', '23:20'), ist('2026-12-15', '01:20'), ist('2026-12-15', '03:20'), ist('2026-12-15', '05:20'), ist('2026-12-15', '07:00')],
        intervals: [30 * MIN, 120 * MIN, 100 * MIN, 30 * MIN],
      },
    },
  ])('$case', async ({ start, until, expected }) => {
    const s = await setup({ start });
    await s.services.mailSync.left();
    await untilClosed(s, until);
    expect({ searches: s.searches(), intervals: s.jobs.intervals }).toEqual(expected);
  });

  it('two mailboxes (ticket 14): one wake searches both', async () => {
    const s = await setup({ mailboxes: [mailbox('mb1'), mailbox('mb2')] });
    await s.services.mailSync.left();
    await untilClosed(s, at(30 * MIN));
    expect(s.searches()).toEqual([at(30 * MIN), at(30 * MIN)]);
    expect(s.jobs.repeatAt).toBe(at(60 * MIN));
  });

  it('Android runs a repeating run 40 minutes late: one fetch then, and the next 30 minutes after it', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    expect(s.jobs.repeatAt).toBe(at(30 * MIN));
    s.clock.set(at(70 * MIN));
    await s.build().mailSync.background();
    s.jobs.repeated(at(70 * MIN));
    expect({ searches: s.searches(), next: s.jobs.repeatAt }).toEqual({ searches: [at(70 * MIN)], next: at(100 * MIN) });
  });

  it('a wake while bapp is open fetches nothing: the foreground triggers run', async () => {
    const s = await setup();
    await s.services.mailSync.opened();
    s.clock.set(at(30 * MIN));
    await s.services.mailSync.background();
    s.jobs.repeated(at(30 * MIN));
    await s.services.mailSync.left();
    expect({ searches: s.searches(), next: s.jobs.repeatAt, intervals: s.jobs.intervals }).toEqual({ searches: [at(0)], next: at(60 * MIN), intervals: [30 * MIN, 30 * MIN] });
  });

  it('a wake in the same process after bapp left: fetches', async () => {
    const s = await setup();
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    await untilClosed(s, at(30 * MIN), { sameProcess: true });
    expect(s.searches()).toEqual([at(0), at(30 * MIN)]);
  });

  // The bug this job fixes: a wake ran but its JS never started (no task, execute refused, headless
  // JS failed), so nothing booked the next wake and fetching stopped until bapp opened.
  it("a repeating run whose JS never starts: the next run still fetches", async () => {
    const s = await setup();
    await s.services.mailSync.left();
    s.clock.set(at(30 * MIN));
    s.jobs.repeated(at(30 * MIN));
    await untilClosed(s, at(60 * MIN));
    expect(s.searches()).toEqual([at(60 * MIN)]);
  });
});

// Ticket 15: the repeating job is held only while a mailbox can be fetched.
describe('MailSyncService: when bapp wakes in the background', () => {
  it.each<{ case: string; mailboxes: Mailbox[]; expected: string | null }>([
    { case: 'a connected mailbox: the repeating job, 30 minutes from now', mailboxes: [mailbox('mb1')], expected: at(30 * MIN) },
    { case: 'no mailbox: no job', mailboxes: [], expected: null },
    { case: 'only a disconnected mailbox: no job until Reconnect', mailboxes: [mailbox('mb1', { state: 'needs-reconnect' })], expected: null },
    { case: 'two mailboxes, one disconnected (ticket 14): the other still holds the job', mailboxes: [mailbox('mb1', { state: 'needs-reconnect' }), mailbox('mb2')], expected: at(30 * MIN) },
  ])('$case', async ({ mailboxes, expected }) => {
    const s = await setup({ mailboxes });
    await s.services.mailSync.left();
    expect(s.jobs.repeatAt).toBe(expected);
  });

  it.each<{ case: string; step: 'opened' | 'left'; mailboxes: Mailbox[]; expected: number[] }>([
    { case: 'app start with a mailbox: the job is held', step: 'opened', mailboxes: [mailbox('mb1')], expected: [30 * MIN] },
    { case: 'app start with no mailbox: none', step: 'opened', mailboxes: [], expected: [] },
    { case: 'leaving with a mailbox: the job is held', step: 'left', mailboxes: [mailbox('mb1')], expected: [30 * MIN] },
  ])('$case', async ({ step, mailboxes, expected }) => {
    const s = await setup({ mailboxes });
    await s.services.mailSync[step]();
    expect(s.jobs.intervals).toEqual(expected);
  });

  it('the last mailbox is removed while closed: the next wake cancels the job', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    await s.mail.disconnect('mb1');
    await untilClosed(s, at(3 * 60 * MIN));
    expect({ searches: s.searches(), next: s.jobs.repeatAt }).toEqual({ searches: [], next: null });
  });

  it('Reset app cancels the wakes', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    await s.services.mailSync.forget();
    expect({ repeat: s.jobs.repeatAt, next: s.jobs.next }).toEqual({ repeat: null, next: null });
  });

  it('a fetch that fails throws, logs the failure, and the repeating job runs again', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    s.mail.search = async () => {
      throw new Error('network');
    };
    s.clock.set(at(30 * MIN));
    await expect(s.build().mailSync.background()).rejects.toThrow('network');
    s.jobs.repeated(at(30 * MIN));
    expect({ next: s.jobs.repeatAt, events: s.events() }).toEqual({ next: at(60 * MIN), events: ['fetch-failed'] });
  });

  it('the interval switch fails: the wake throws and the job keeps its old interval, never stopped', async () => {
    const s = await setup({ start: ist('2026-12-14', '22:50') });
    await s.services.mailSync.left();
    s.jobs.repeatEvery = async () => {
      throw new Error('WorkManager is busy');
    };
    s.clock.set(ist('2026-12-14', '23:20'));
    await expect(s.build().mailSync.background()).rejects.toThrow('WorkManager is busy');
    expect({ repeatMs: s.jobs.repeatMs, saved: (await s.services.settings.get('backgroundFetch')).repeatMs, searches: s.searches() }).toEqual({
      repeatMs: 30 * MIN,
      saved: 30 * MIN,
      searches: [ist('2026-12-14', '23:20')],
    });
  });

  // Holding the repeating job fails (WorkManager refused): what does not depend on it still runs,
  // then the error is thrown for the error banner.
  it.each<{ case: string; step: 'opened' | 'left'; expected: { searches: string[]; wakeNow: string | null } }>([
    { case: 'at app open: app open still fetches, then throws', step: 'opened', expected: { searches: [at(0)], wakeNow: null } },
    { case: 'at leave with a pace wait: the wake now is still asked, then throws', step: 'left', expected: { searches: [at(0)], wakeNow: at(0) } },
  ])('$case', async ({ step, expected }) => {
    const s = await setup();
    for (let i = 0; i < 60; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    if (step === 'left') await s.services.mailSync.opened();
    s.jobs.repeatEvery = async () => {
      throw new Error('WorkManager is busy');
    };
    await expect(s.services.mailSync[step]()).rejects.toThrow('WorkManager is busy');
    expect({ searches: s.searches(), wakeNow: s.jobs.next }).toEqual(expected);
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

// Spec, fetch triggers: a pending payment's follow-ups at return, +2, +5 and +10 minutes run only
// while bapp stays open (ADR 0002). Closed, the repeating job and a Gmail notification fetch.
describe('MailSyncService.background: no follow-ups with bapp closed', () => {
  it.each<{ case: string; entries: Entry[]; leaveAtMs: number; expected: string[] }>([
    { case: 'left at +3 minutes: +0 and +2 ran open, +5 and +10 never run closed', entries: [pendingPayment], leaveAtMs: 3 * MIN, expected: [at(0), at(2 * MIN), at(30 * MIN)] },
    { case: 'left at once: no follow-up runs closed, only the schedule', entries: [pendingPayment], leaveAtMs: 0, expected: [at(0), at(30 * MIN)] },
    { case: 'nothing pending: only the schedule', entries: [], leaveAtMs: 0, expected: [at(0), at(30 * MIN)] },
  ])('$case', async ({ entries, leaveAtMs, expected }) => {
    const s = await setup({ entries });
    await s.services.mailSync.opened();
    await stayOpen(s, at(leaveAtMs));
    await s.services.mailSync.left();
    await untilClosed(s, at(40 * MIN));
    expect({ searches: s.searches(), wakesNow: s.android.started.filter((w) => w.launch === 'one-off') }).toEqual({ searches: expected, wakesNow: [] });
  });

  it('returning to bapp restarts the follow-ups from the return; leaving again drops them', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    await untilClosed(s, at(3 * MIN));
    s.clock.set(at(4 * MIN));
    await s.services.mailSync.opened();
    await stayOpen(s, at(4 * MIN + 3 * MIN));
    await s.services.mailSync.left();
    await untilClosed(s, at(20 * MIN));
    // Open: the return at +4 and its +2 at +6. Closed: nothing until the repeating job at +30.
    expect(s.searches()).toEqual([at(0), at(4 * MIN), at(6 * MIN)]);
  });

  // State saved by an older version: follow-up times, and a follow-up that hit the pace. Both are
  // dropped, never run; the first wake holds the repeating job. The last fetch was 5 minutes ago, so
  // app open skips as recent and only a stale follow-up would search.
  it.each<{ case: string; old: object; step: 'wake' | 'open'; expected: { searches: string[]; saved: object } }>([
    {
      case: 'saved follow-up times, at a wake',
      old: { followUps: [at(-3 * MIN), at(5 * MIN)], waits: {}, nextScheduleAt: at(30 * MIN) }, step: 'wake',
      expected: { searches: [], saved: { waits: {}, nextScheduleAt: at(30 * MIN), repeatMs: 30 * MIN } },
    },
    {
      case: 'a saved follow-up pace wait, at a wake',
      old: { followUps: [], waits: { 'follow-up': at(-MIN) }, nextScheduleAt: at(30 * MIN) }, step: 'wake',
      expected: { searches: [], saved: { waits: {}, nextScheduleAt: at(30 * MIN), repeatMs: 30 * MIN } },
    },
    {
      case: 'a saved follow-up pace wait, at app open',
      old: { followUps: [], waits: { 'follow-up': at(-MIN) }, nextScheduleAt: at(30 * MIN) }, step: 'open',
      expected: { searches: [], saved: { waits: {}, nextScheduleAt: at(30 * MIN), repeatMs: 30 * MIN } },
    },
  ])('$case', async ({ old, step, expected }) => {
    const last = at(-5 * MIN);
    const s = await setup({ fetchState: { mailboxes: { mb1: { lastSuccessAt: last, read: {}, minute: null, backoff: null, discoveredAt: last } }, day: null } });
    await s.repos.settings.set('backgroundFetch', old as never, at(0));
    if (step === 'wake') await s.build().mailSync.background();
    else {
      await s.services.mailSync.opened();
      await stayOpen(s, at(MIN));
    }
    expect({ searches: s.searches(), saved: await s.services.settings.get('backgroundFetch') }).toEqual(expected);
  });
});

// Spec, fetch policy: scheduled fetches respect the 75% fuse and back-off.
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

  it('a rate limit backs off: the next wake asks again once it ends', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    s.mail.rateLimit(1);
    await untilClosed(s, at(60 * MIN));
    expect(s.searches()).toEqual([at(30 * MIN), at(60 * MIN)]);
    expect((await s.services.settings.get('mailFetch')).mailboxes.mb1.backoff).toBeNull();
  });
});

// Ticket 08 follow-up 4: a paced first sync goes on in the background, inside the same wake.
describe('MailSyncService.background: pace', () => {
  it('a first sync of 60 alerts reads 50 at 11:00 and the other 10 at 11:01, in one wake', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    await s.services.mailSync.left();
    await untilClosed(s, at(32 * MIN));
    const reads = s.calls.filter((c) => c.kind === 'read');
    expect({ reads: reads.length, first: reads.filter((c) => c.at === at(30 * MIN)).length, searches: s.searches(), wakes: s.android.started.length }).toEqual({ reads: 60, first: 50, searches: [at(30 * MIN), at(31 * MIN)], wakes: 1 });
    // The run ended at 11:01: the next one is 30 minutes after that.
    expect(s.jobs.repeatAt).toBe(at(61 * MIN));
  });

  it('a pace wait left in the foreground goes on in the background, from a wake now', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    expect(s.jobs.next).toBe(at(0));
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

// Ticket 15 follow-up: each trigger a wake runs writes one background log line, counts only.
describe('MailSyncService.background: the background log', () => {
  it.each<{ case: string; email?: number; fetchState?: MailFetchState; expected: BackgroundLogEvent[] }>([
    { case: 'a fetch that found a fresh debit: read 1, asked 1 card', email: 29 * MIN, expected: [{ event: 'fetch', trigger: 'schedule', mailboxes: 1, read: 1, cards: 1 }] },
    { case: 'a fetch that found nothing', expected: [{ event: 'fetch', trigger: 'schedule', mailboxes: 1, read: 0, cards: 0 }] },
    { case: 'at 75% of the fuse: skipped with its reason', fetchState: { mailboxes: {}, day: { key: '2026-12-14', units: 7500 } }, expected: [{ event: 'fetch-skipped', trigger: 'schedule', reason: 'fuse-soft' }] },
  ])('$case', async ({ email, fetchState, expected }) => {
    const s = await setup({ fetchState: fetchState ?? { mailboxes: { mb1: { lastSuccessAt: at(-60 * MIN), read: {}, minute: null, backoff: null, discoveredAt: at(-60 * MIN) } }, day: null } });
    await s.services.mailSync.left();
    if (email !== undefined) s.mail.deliver('mb1', hdfcEmail('m1', email));
    await untilClosed(s, at(30 * MIN));
    expect(s.log.lines).toEqual(expected.map((e) => ({ ...e, at: at(30 * MIN) })));
  });

  it('a line never holds the mailbox, the sender, the payee or the email text', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    s.mail.deliver('mb1', hdfcEmail('m1', 29 * MIN));
    await untilClosed(s, at(30 * MIN));
    expect(JSON.stringify(s.log.lines)).not.toMatch(/mb1|example\.com|HDFC|hdfc|sharma|SHARMA|634812345678|4321|debited/);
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
    expect(s.jobs.repeatAt).toBeNull();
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
// returning and wakes can overlap; no wait or wake is lost.
describe('MailSyncService: overlapping leave, return and wake', () => {
  it('bapp opens and leaves while a wake fetches: the follow-ups stop with the leave, the job goes on', async () => {
    // Today's discovery already ran: the wake runs one search, so its time is the wake's.
    const fetchState: MailFetchState = { mailboxes: { mb1: { lastSuccessAt: at(-60 * MIN), read: {}, minute: null, backoff: null, discoveredAt: at(-60 * MIN) } }, day: null };
    const s = await setup({ entries: [pendingPayment], fetchState });
    await s.services.mailSync.left();
    s.clock.set(at(30 * MIN));
    const release = holdSearches(s);
    const wake = s.services.mailSync.background();
    await settle();
    s.clock.set(at(31 * MIN));
    const opening = s.services.mailSync.opened();
    await settle();
    await s.services.mailSync.left();
    release();
    await Promise.all([wake, opening]);
    s.jobs.repeated(at(31 * MIN));
    await untilClosed(s, at(45 * MIN));
    // The wake at +30. The return at +31 is inside its merge gap; its follow-ups stopped when bapp left.
    expect({ searches: s.searches(), next: s.jobs.repeatAt }).toEqual({ searches: [at(30 * MIN)], next: at(61 * MIN) });
  });

  // A repeating run and a one-off wake can run at once in one process: they run one after another.
  it('two wakes at once in one process: the second starts when the first ends', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    s.clock.set(at(30 * MIN));
    const release = holdSearches(s);
    const first = s.services.mailSync.background();
    const second = s.services.mailSync.background();
    await settle();
    expect(s.events()).toEqual([]);
    release();
    await Promise.all([first, second]);
    expect({ searches: s.searches(), events: s.events() }).toEqual({ searches: [at(30 * MIN)], events: ['fetch', 'nothing-due'] });
  });

  it('a fetch started in the foreground hits the pace after bapp left: a wake now goes on with it', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    const release = holdSearches(s);
    const opening = s.services.mailSync.opened();
    await settle();
    await s.services.mailSync.left();
    release();
    await opening;
    expect(s.jobs.next).toBe(at(0));
    await untilClosed(s, at(2 * MIN));
    expect(s.calls.filter((c) => c.kind === 'read').length).toBe(60);
  });

  it('a wake that cannot read what the background holds: throws, fetches nothing, and the job stays', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    s.clock.set(at(30 * MIN));
    const get = s.repos.settings.get.bind(s.repos.settings);
    s.repos.settings.get = async (key) => {
      if (key === 'backgroundFetch') throw new Error('database is locked');
      return get(key);
    };
    await expect(s.build().mailSync.background()).rejects.toThrow('database is locked');
    expect({ searches: s.searches(), repeatMs: s.jobs.repeatMs }).toEqual({ searches: [], repeatMs: 30 * MIN });
  });

  it('Reset app during a wake: no wake and no background work left after it', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    s.clock.set(at(30 * MIN));
    const release = holdSearches(s);
    const wake = s.services.mailSync.background();
    await settle();
    const opening = s.services.mailSync.opened();
    const resetting = s.services.data.reset();
    await settle();
    release();
    await Promise.all([wake, opening, resetting]);
    expect({ next: s.jobs.next, repeat: s.jobs.repeatAt, state: await s.services.settings.get('backgroundFetch'), log: s.log.lines }).toEqual({
      next: null,
      repeat: null,
      state: { waits: {}, nextScheduleAt: null },
      log: [],
    });
  });

  it('bapp returns while a wake fetches and that fetch hits the pace: the foreground goes on with it', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i += 1) s.mail.deliver('mb1', hdfcEmail(`m${i}`, -(i + 1) * MIN, String(634812345000 + i)));
    await s.services.mailSync.left();
    s.clock.set(at(30 * MIN));
    const release = holdSearches(s);
    const wake = s.services.mailSync.background();
    await settle();
    const opening = s.services.mailSync.opened();
    await settle();
    release();
    const [again] = await Promise.all([wake, opening]);
    expect({ again, due: s.services.mailSync.nextDue(), waits: (await s.services.settings.get('backgroundFetch')).waits }).toEqual({ again: null, due: at(31 * MIN), waits: {} });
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
