// Ticket 17, faster email detection (.scratch/bank-email/spec.md, fetch triggers and fetch policy;
// SPEC.md section 5, bank email). Runs with TZ=Asia/Kolkata (jest setup): at(0) is 10:30 in India.
// The memory payment notifications repository plays the native listener: `postGmail` is the Gmail
// app posting a notification, and a match asks Android for a one-off wake now, as the listener does.
// `untilClosed` runs each wake on time with bapp closed, as WorkManager would (`src/testing/background.ts`):
// a wake waits inside itself for a gap end or a retry due soon (ADR 0002).
import { MemoryBackgroundJobsRepository } from '@/repositories/background-jobs/memory';
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { MemoryWalletCardRepository } from '@/repositories/wallet-card/memory';
import { playAndroid } from '@/testing/background';
import { memoryRepositories } from '@/testing/services';
import type { MailFetchState } from '@/types/fetch';
import type { Entry, Wallet } from '@/types/ledger';
import type { Mailbox, MailMessage } from '@/types/mail';
import type { PermissionState } from '@/types/device';

import { movableClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';

const CONNECTED = '2026-12-01T00:00:00.000Z';
const T0 = Date.parse('2026-12-14T05:00:00.000Z'); // 10:30 in India
const SEC = 1000;
const MIN = 60 * SEC;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const REF = '634812345678';
const BANK = 'HDFC Bank InstaAlerts';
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

/** Every mailbox last fetched in full `ms` after T0, early in the day (no fuse spent), discovery done. */
const fetchedAt = (ms: number, units = 0, ids = ['mb1']): MailFetchState => ({
  mailboxes: Object.fromEntries(ids.map((id) => [id, { lastSuccessAt: at(ms), read: {}, minute: null, backoff: null, discoveredAt: at(ms) }])),
  day: { key: '2026-12-14', units },
});

type Options = { start?: string; mailboxes?: Mailbox[]; entries?: Entry[]; fetchState?: MailFetchState; on?: boolean; access?: PermissionState };

async function setup(over: Options = {}) {
  const clock = movableClock(over.start ?? at(0));
  const mail = new MemoryMailRepository(over.mailboxes ?? [mailbox('mb1')]);
  const backgroundJobs = new MemoryBackgroundJobsRepository(() => clock.now());
  const paymentNotifications = new MemoryPaymentNotificationsRepository(over.access ?? 'granted');
  // The listener asks Android for a wake now; WorkManager holds one one-off wake and replaces it.
  paymentNotifications.onGmailAsk = () => void backgroundJobs.wakeNow();
  const walletCard = new MemoryWalletCardRepository('ready');
  const repos = { ...memoryRepositories(), mail, backgroundJobs, paymentNotifications, walletCard };
  await repos.settings.set('onboardedAt', CONNECTED, at(0));
  await repos.settings.set('mailFetch', over.fetchState ?? fetchedAt(-30 * MIN), at(0));
  for (const w of WALLETS) await repos.wallets.insert(w, at(0));
  for (const e of over.entries ?? []) await repos.entries.insert(e, at(0));
  const calls: { kind: 'authorize' | 'search' | 'read'; mailboxId: string; at: string }[] = [];
  const authorize = mail.authorize.bind(mail);
  const search = mail.search.bind(mail);
  const read = mail.read.bind(mail);
  mail.authorize = (id) => (calls.push({ kind: 'authorize', mailboxId: id, at: clock.now() }), authorize(id));
  mail.search = (id, query) => (calls.push({ kind: 'search', mailboxId: id, at: clock.now() }), search(id, query));
  mail.read = (id, messageId) => (calls.push({ kind: 'read', mailboxId: id, at: clock.now() }), read(id, messageId));
  /** A new JS process: the services start empty, the settings and repositories stay. */
  const build = () => createServices(repos, { clock, ids: sequentialIds() });
  const services = build();
  // Turned on in Settings, which tells the listener at once.
  if (over.on ?? true) await services.fasterEmail.setOn(true);
  // One entry per mailbox fetch: each fetch authorizes once, then searches. Two fetches at one
  // instant are two entries.
  const searched = (c: (typeof calls)[number], i: number) => c.kind === 'authorize' && calls.slice(i + 1).find((n) => n.mailboxId === c.mailboxId)?.kind === 'search';
  const byMailbox = () => calls.filter(searched).map((c) => `${c.mailboxId} ${c.at}`);
  const searches = () => byMailbox().map((k) => k.split(' ')[1]);
  const android = playAndroid(backgroundJobs, clock, build);
  return { clock, mail, repos, jobs: backgroundJobs, android, listener: paymentNotifications, walletCard, services, build, searches, byMailbox };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** bapp stays closed until `until`: Android runs each wake on time, each in a new JS process. */
async function untilClosed(s: Setup, until: string) {
  await s.android.until(until);
}

/** Keeps bapp open until `until`: runs every follow-up and wait on time, as the foreground hook does. */
async function stayOpen(s: Setup, until: string) {
  for (let next = s.services.mailSync.nextDue(); next !== null && next <= until; next = s.services.mailSync.nextDue()) {
    s.clock.set(next);
    await s.services.mailSync.due();
  }
  s.clock.set(until);
}

/** With bapp closed, the Gmail app posts a notification from `title` at `ms`. */
async function postClosed(s: Setup, ms: number, title: string | null = BANK) {
  await untilClosed(s, at(ms));
  s.listener.postGmail(title, at(ms));
}

/** With bapp open, the Gmail app posts a notification from `title` at `ms`; its wake runs in this process. */
async function postOpen(s: Setup, ms: number, title: string | null = BANK) {
  await stayOpen(s, at(ms));
  if (!s.listener.postGmail(title, at(ms))) return;
  s.jobs.next = null;
  await s.services.mailSync.background();
}

// Spec, fetch triggers: "Gmail notification: the existing notification listener reads only the sender
// name and asks for a fetch." Fetch policy: "a Gmail-notification trigger waits until the gap ends.
// Several triggers inside one gap make one fetch." Retry: "one fetch 60 s later".
describe('Faster email detection: a Gmail notification with bapp closed', () => {
  it.each<{ case: string; fetchState?: MailFetchState; posts: { ms: number; title?: string | null }[]; email?: number; on?: boolean; expected: string[] }>([
    { case: 'a bank email notification: one fetch at once', posts: [{ ms: 5 * MIN }], email: 5 * MIN, expected: [at(5 * MIN)] },
    { case: 'a notification from a person: nothing fetched', posts: [{ ms: 5 * MIN, title: 'Ravi Kumar' }], email: 5 * MIN, expected: [] },
    { case: 'a notification with no sender name: nothing fetched', posts: [{ ms: 5 * MIN, title: null }], expected: [] },
    { case: 'faster email detection off: a bank notification fetches nothing', on: false, posts: [{ ms: 5 * MIN }], email: 5 * MIN, expected: [] },
    {
      case: 'one minute after the last fetch: it waits for the merge gap to end, never dropped',
      fetchState: fetchedAt(4 * MIN), posts: [{ ms: 5 * MIN }], email: 5 * MIN, expected: [at(6 * MIN)],
    },
    {
      case: 'one second inside the merge gap: it fetches one second later',
      fetchState: fetchedAt(3 * MIN + SEC), posts: [{ ms: 5 * MIN }], email: 5 * MIN, expected: [at(5 * MIN + SEC)],
    },
    {
      case: 'three notifications inside one gap: one fetch when it ends',
      fetchState: fetchedAt(4 * MIN), posts: [{ ms: 4 * MIN + 30 * SEC }, { ms: 5 * MIN }, { ms: 5 * MIN + 30 * SEC }], email: 4 * MIN, expected: [at(6 * MIN)],
    },
    { case: "Gmail's search has not caught up: one retry 60 s later, then none", posts: [{ ms: 5 * MIN }], expected: [at(5 * MIN), at(6 * MIN)] },
    { case: 'a notification at 75% of the daily fuse: nothing fetched', fetchState: fetchedAt(-30 * MIN, 7500), posts: [{ ms: 5 * MIN }], email: 5 * MIN, expected: [] },
  ])('$case', async ({ fetchState, posts, email, on, expected }) => {
    const s = await setup({ fetchState, on });
    await s.services.mailSync.left();
    if (email !== undefined) s.mail.deliver('mb1', hdfcEmail('m1', email));
    for (const post of posts) await postClosed(s, post.ms, post.title === undefined ? BANK : post.title);
    // The schedule's first wake is at +30 minutes; stop before it.
    await untilClosed(s, at(20 * MIN));
    expect(s.searches()).toEqual(expected);
  });

  it('the email reaches the search after the first fetch: the retry reads it, then nothing more', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    await postClosed(s, 5 * MIN);
    await untilClosed(s, at(5 * MIN + 30 * SEC));
    s.mail.deliver('mb1', hdfcEmail('m1', 5 * MIN));
    await untilClosed(s, at(20 * MIN));
    expect(s.searches()).toEqual([at(5 * MIN), at(6 * MIN)]);
    expect((await s.services.settings.get('emailQueue')).map((q) => q.signal.messageId)).toEqual(['m1']);
  });

  it('a Gmail wake books nothing after it: the repeating job keeps its time', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    expect(s.jobs.repeatAt).toBe(at(30 * MIN));
    s.mail.deliver('mb1', hdfcEmail('m1', 5 * MIN));
    await postClosed(s, 5 * MIN);
    expect(s.jobs.next).toBe(at(5 * MIN));
    await untilClosed(s, at(5 * MIN));
    expect({ next: s.jobs.next, repeat: s.jobs.repeatAt }).toEqual({ next: null, repeat: at(30 * MIN) });
  });

  // ADR 0002: a one-off Gmail wake and the repeating run can land close together. A Gmail wake up to
  // 5 minutes before the schedule runs it too (merge gap: no second Gmail call) and moves it on, so
  // the repeating run right after fetches nothing.
  it.each<{ case: string; postMs: number; expected: string[] }>([
    { case: 'a notification 1 minute before the repeating run: one fetch', postMs: 29 * MIN, expected: [at(29 * MIN)] },
    { case: 'exactly 5 minutes before: one fetch', postMs: 25 * MIN, expected: [at(25 * MIN)] },
    { case: '6 minutes before: the repeating run fetches too', postMs: 24 * MIN, expected: [at(24 * MIN), at(30 * MIN)] },
  ])('$case', async ({ postMs, expected }) => {
    const s = await setup();
    await s.services.mailSync.left();
    // The repeating run before this one set the schedule for 11:00, the run at +30.
    await s.repos.settings.set('backgroundFetch', { waits: {}, nextScheduleAt: at(30 * MIN), repeatMs: 30 * MIN }, at(0));
    s.mail.deliver('mb1', hdfcEmail('m1', postMs));
    await postClosed(s, postMs);
    await untilClosed(s, at(40 * MIN));
    expect(s.searches()).toEqual(expected);
  });

  it('two mailboxes: one notification fetches both once', async () => {
    const s = await setup({ mailboxes: [mailbox('mb1'), mailbox('mb2')], fetchState: fetchedAt(-30 * MIN, 0, ['mb1', 'mb2']) });
    await s.services.mailSync.left();
    s.mail.deliver('mb2', hdfcEmail('m1', 5 * MIN));
    await postClosed(s, 5 * MIN);
    await untilClosed(s, at(20 * MIN));
    expect(s.searches()).toEqual([at(5 * MIN), at(5 * MIN)]);
  });

  // Two mailboxes whose last fetches differ (one paced or failed earlier) end their gaps at different
  // times. Each fetches once for the notification, when its own gap ends; a mailbox fetched for it is
  // not fetched again when the other's gap ends (bug: they took turns every 2 minutes all day).
  it.each<{ case: string; email?: number; expected: string[] }>([
    { case: 'the email is found: each mailbox once, at its own gap end', email: 5 * MIN, expected: [`mb1 ${at(6 * MIN)}`, `mb2 ${at(6 * MIN + 30 * SEC)}`] },
    {
      case: "Gmail's search has not caught up: each once, then one retry of both",
      expected: [`mb1 ${at(6 * MIN)}`, `mb2 ${at(6 * MIN + 30 * SEC)}`, `mb1 ${at(7 * MIN)}`, `mb2 ${at(7 * MIN)}`],
    },
  ])('two mailboxes with different gap ends: $case', async ({ email, expected }) => {
    const fetchState: MailFetchState = { mailboxes: { ...fetchedAt(4 * MIN).mailboxes, ...fetchedAt(4 * MIN + 30 * SEC, 0, ['mb2']).mailboxes }, day: { key: '2026-12-14', units: 0 } };
    const s = await setup({ mailboxes: [mailbox('mb1'), mailbox('mb2')], fetchState });
    await s.services.mailSync.left();
    if (email !== undefined) s.mail.deliver('mb1', hdfcEmail('m1', email));
    await postClosed(s, 5 * MIN);
    await untilClosed(s, at(25 * MIN));
    expect(s.byMailbox()).toEqual(expected);
  });

  // Bug: the second mailbox's gap end ran late, past the first mailbox's gap. The first was fetched
  // again, and the empty result started a second retry.
  it('two mailboxes, Android ends the wake before the second gap end: a later wake fetches only the second, one retry', async () => {
    const fetchState: MailFetchState = { mailboxes: { ...fetchedAt(4 * MIN).mailboxes, ...fetchedAt(4 * MIN + 30 * SEC, 0, ['mb2']).mailboxes }, day: { key: '2026-12-14', units: 0 } };
    const s = await setup({ mailboxes: [mailbox('mb1'), mailbox('mb2')], fetchState });
    await s.services.mailSync.left();
    await postClosed(s, 5 * MIN);
    await untilClosed(s, at(6 * MIN));
    expect(s.android.waiting()).toBe(true);
    // Android ends the process; the next wake runs at 8:05 after T0.
    s.android.kill();
    s.clock.set(at(8 * MIN + 5 * SEC));
    await s.build().mailSync.background();
    await untilClosed(s, at(25 * MIN));
    expect(s.byMailbox()).toEqual([`mb1 ${at(6 * MIN)}`, `mb2 ${at(8 * MIN + 5 * SEC)}`, `mb1 ${at(8 * MIN + 5 * SEC)}`]);
  });

  // Bug: a retry and a later notification due at one late wake ran the retry first; the Gmail fetch
  // then counted as already fetched, and its empty result never retried.
  it('a retry and a later notification due at one late wake: the Gmail fetch goes first and keeps its retry', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    await postClosed(s, 5 * MIN);
    await postClosed(s, 5 * MIN + SEC);
    await untilClosed(s, at(5 * MIN + SEC));
    // The first wake waits inside itself for its retry; the second notification's wake waits for it.
    expect({ waiting: s.android.waiting(), next: s.jobs.next }).toEqual({ waiting: true, next: at(5 * MIN + SEC) });
    // Android ends the first wake and holds the second until 7:30 after T0.
    s.android.kill();
    s.clock.set(at(7 * MIN + 30 * SEC));
    await untilClosed(s, at(25 * MIN));
    expect(s.searches()).toEqual([at(5 * MIN), at(7 * MIN + 30 * SEC), at(8 * MIN + 30 * SEC)]);
  });

  // Bug: the same two came due together when bapp opened; the retry searched again at that moment.
  it('a retry and a gap wait both due when bapp opens: one fetch, then its retry', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    await postClosed(s, 5 * MIN);
    await postClosed(s, 5 * MIN + SEC);
    await untilClosed(s, at(5 * MIN + SEC));
    // Doze holds the wakes; you open bapp at 7:30 after T0.
    s.jobs.next = null;
    s.clock.set(at(7 * MIN + 30 * SEC));
    await s.services.mailSync.opened();
    await stayOpen(s, at(25 * MIN));
    expect(s.searches()).toEqual([at(5 * MIN), at(7 * MIN + 30 * SEC), at(8 * MIN + 30 * SEC)]);
  });

  it('a payment pending when bapp left: the Gmail fetch and its retry run closed, no follow-ups', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.opened();
    await s.services.mailSync.left();
    s.clock.set(at(2 * MIN));
    s.listener.postGmail(BANK, at(2 * MIN));
    await untilClosed(s, at(20 * MIN));
    expect(s.searches()).toEqual([at(0), at(2 * MIN), at(3 * MIN)]);
  });

  it('the debit a Gmail-notification fetch finds confirms the pending payment at the next scan', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.left();
    s.mail.deliver('mb1', hdfcEmail('m1', 5 * MIN));
    await postClosed(s, 5 * MIN);
    await untilClosed(s, at(5 * MIN));
    await s.build().sms.scanAndMatch();
    expect((await s.repos.entries.get('pay'))?.status).toBe('confirmed');
  });
});

describe('Faster email detection: a Gmail notification with bapp open', () => {
  it.each<{ case: string; posts: { ms: number; title?: string }[]; email?: number; expected: string[] }>([
    { case: 'a bank email notification: one fetch at once', posts: [{ ms: 5 * MIN }], email: 5 * MIN, expected: [at(0), at(5 * MIN)] },
    { case: 'a notification from a person: nothing fetched', posts: [{ ms: 5 * MIN, title: 'Ravi Kumar' }], email: 5 * MIN, expected: [at(0)] },
    { case: 'one minute after the open fetch: waits for the gap to end', posts: [{ ms: MIN }], email: MIN, expected: [at(0), at(2 * MIN)] },
    { case: 'two inside one gap: one fetch when it ends', posts: [{ ms: 30 * SEC }, { ms: 90 * SEC }], email: 30 * SEC, expected: [at(0), at(2 * MIN)] },
    { case: "Gmail's search has not caught up: one retry 60 s later, then none", posts: [{ ms: 5 * MIN }], expected: [at(0), at(5 * MIN), at(6 * MIN)] },
  ])('$case', async ({ posts, email, expected }) => {
    const s = await setup();
    await s.services.mailSync.opened();
    if (email !== undefined) s.mail.deliver('mb1', hdfcEmail('m1', email));
    for (const post of posts) await postOpen(s, post.ms, post.title ?? BANK);
    await stayOpen(s, at(20 * MIN));
    expect(s.searches()).toEqual(expected);
  });

  it('two mailboxes with different gap ends: each fetches once for the notification', async () => {
    const fetchState: MailFetchState = { mailboxes: { ...fetchedAt(-MIN).mailboxes, ...fetchedAt(-30 * SEC, 0, ['mb2']).mailboxes }, day: { key: '2026-12-14', units: 0 } };
    const s = await setup({ mailboxes: [mailbox('mb1'), mailbox('mb2')], fetchState });
    await s.services.mailSync.opened();
    s.mail.deliver('mb1', hdfcEmail('m1', 0));
    await postOpen(s, 0);
    await stayOpen(s, at(20 * MIN));
    expect(s.byMailbox()).toEqual([`mb1 ${at(MIN)}`, `mb2 ${at(90 * SEC)}`]);
  });

  it('bapp leaves while one mailbox waits: the wakes fetch only that one', async () => {
    const fetchState: MailFetchState = { mailboxes: { ...fetchedAt(-MIN).mailboxes, ...fetchedAt(-30 * SEC, 0, ['mb2']).mailboxes }, day: { key: '2026-12-14', units: 0 } };
    const s = await setup({ mailboxes: [mailbox('mb1'), mailbox('mb2')], fetchState });
    await s.services.mailSync.opened();
    s.mail.deliver('mb1', hdfcEmail('m1', 0));
    await postOpen(s, 0);
    await stayOpen(s, at(MIN));
    await s.services.mailSync.left();
    await untilClosed(s, at(20 * MIN));
    expect(s.byMailbox()).toEqual([`mb1 ${at(MIN)}`, `mb2 ${at(90 * SEC)}`]);
  });

  it('a follow-up due as the gap wait ends: the Gmail fetch goes first and keeps its retry', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.opened();
    await postOpen(s, MIN);
    await stayOpen(s, at(20 * MIN));
    expect(s.searches()).toEqual([at(0), at(2 * MIN), at(3 * MIN), at(5 * MIN), at(10 * MIN)]);
  });

  it('the debit it finds confirms the pending payment at once', async () => {
    const s = await setup({ entries: [pendingPayment] });
    await s.services.mailSync.opened();
    s.mail.deliver('mb1', hdfcEmail('m1', 5 * MIN));
    await postOpen(s, 5 * MIN);
    expect((await s.repos.entries.get('pay'))?.status).toBe('confirmed');
  });

  it('bapp opens before the wake runs: one fetch on opening, and the wake fetches nothing more', async () => {
    const s = await setup();
    await s.services.mailSync.left();
    s.mail.deliver('mb1', hdfcEmail('m1', 5 * MIN));
    s.clock.set(at(5 * MIN));
    s.listener.postGmail(BANK, at(5 * MIN));
    await s.services.mailSync.opened();
    await s.services.mailSync.background();
    await stayOpen(s, at(20 * MIN));
    expect(s.searches()).toEqual([at(5 * MIN)]);
  });

  it('bapp leaves while the gap wait is pending: the wakes run it when the gap ends', async () => {
    const s = await setup();
    await s.services.mailSync.opened();
    s.mail.deliver('mb1', hdfcEmail('m1', MIN));
    await postOpen(s, MIN);
    await s.services.mailSync.left();
    await untilClosed(s, at(20 * MIN));
    expect(s.searches()).toEqual([at(0), at(2 * MIN)]);
  });
});

// Mail sync step 9 (ticket 16) for the Gmail trigger: the fetch a notification starts asks the
// wallet card once for a fresh outside payment, from a background wake or with bapp open (the
// native card stays shut in front but records the payment). Also after a gap wait or from the retry,
// and once when both mailboxes read the same alert at different gap ends.
describe('Faster email detection: the wallet card for what a Gmail-notification fetch finds', () => {
  const card = (mailboxId: string, messageId: string) => `e-${mailboxId}-${messageId}`;
  const both = (ms: number): MailFetchState => ({ mailboxes: { ...fetchedAt(ms).mailboxes, ...fetchedAt(ms + 30 * SEC, 0, ['mb2']).mailboxes }, day: { key: '2026-12-14', units: 0 } });
  it.each<{ case: string; open: boolean; fetchState?: MailFetchState; mailboxes?: Mailbox[]; emails: { mailbox: string; id: string; ms: number; after?: number }[]; post: number; entries?: Entry[]; expected: string[] }>([
    { case: 'closed: a fresh outside payment asks once', open: false, emails: [{ mailbox: 'mb1', id: 'm1', ms: 5 * MIN }], post: 5 * MIN, expected: [card('mb1', 'm1')] },
    { case: 'open: a fresh outside payment asks once', open: true, emails: [{ mailbox: 'mb1', id: 'm1', ms: 5 * MIN }], post: 5 * MIN, expected: [card('mb1', 'm1')] },
    { case: 'closed, inside the merge gap: asks once when the gap ends', open: false, fetchState: fetchedAt(4 * MIN), emails: [{ mailbox: 'mb1', id: 'm1', ms: 5 * MIN }], post: 5 * MIN, expected: [card('mb1', 'm1')] },
    { case: 'open, inside the merge gap: asks once when the gap ends', open: true, emails: [{ mailbox: 'mb1', id: 'm1', ms: MIN }], post: MIN, expected: [card('mb1', 'm1')] },
    {
      case: 'closed, the search catches up only for the retry: the retry asks once',
      open: false, emails: [{ mailbox: 'mb1', id: 'm1', ms: 5 * MIN, after: 5 * MIN + 30 * SEC }], post: 5 * MIN, expected: [card('mb1', 'm1')],
    },
    {
      case: 'open, the search catches up only for the retry: the retry asks once',
      open: true, emails: [{ mailbox: 'mb1', id: 'm1', ms: 5 * MIN, after: 5 * MIN + 30 * SEC }], post: 5 * MIN, expected: [card('mb1', 'm1')],
    },
    {
      case: 'closed, the same alert in two mailboxes with different gap ends: asks once',
      open: false, mailboxes: [mailbox('mb1'), mailbox('mb2')], fetchState: both(4 * MIN),
      emails: [{ mailbox: 'mb1', id: 'm1', ms: 5 * MIN }, { mailbox: 'mb2', id: 'x1', ms: 5 * MIN }], post: 5 * MIN, expected: [card('mb1', 'm1')],
    },
    {
      case: 'open, the same alert in two mailboxes with different gap ends: asks once',
      open: true, mailboxes: [mailbox('mb1'), mailbox('mb2')], fetchState: both(-MIN),
      emails: [{ mailbox: 'mb1', id: 'm1', ms: 0 }, { mailbox: 'mb2', id: 'x1', ms: 0 }], post: 0, expected: [card('mb1', 'm1')],
    },
    { case: 'closed, a bapp payment pending near it: no card (rule 4)', open: false, entries: [pendingPayment], emails: [{ mailbox: 'mb1', id: 'm1', ms: 0 }], post: 0, expected: [] },
    { case: 'closed, an alert 11 minutes old: stale, no card', open: false, emails: [{ mailbox: 'mb1', id: 'm1', ms: -6 * MIN }], post: 5 * MIN, expected: [] },
  ])('$case', async ({ open, fetchState, mailboxes, emails, post, entries, expected }) => {
    const s = await setup({ fetchState, mailboxes, entries });
    if (open) await s.services.mailSync.opened();
    else await s.services.mailSync.left();
    for (const e of emails) if (e.after === undefined) s.mail.deliver(e.mailbox, hdfcEmail(e.id, e.ms));
    if (open) await postOpen(s, post);
    else await postClosed(s, post);
    for (const e of emails) {
      if (e.after === undefined) continue;
      if (open) await stayOpen(s, at(e.after));
      else await untilClosed(s, at(e.after));
      s.mail.deliver(e.mailbox, hdfcEmail(e.id, e.ms));
    }
    if (open) await stayOpen(s, at(20 * MIN));
    else await untilClosed(s, at(20 * MIN));
    expect(s.walletCard.shown.map((r) => r.signalId)).toEqual(expected);
  });
});

// Spec, fetch triggers: the listener "reads only the sender name and asks for a fetch. Its text is
// never parsed into a signal." What crosses to bapp is the time it asked; nothing of the notification.
describe('Faster email detection: the listener keeps nothing from a notification', () => {
  it.each<{ case: string; title: string | null; expected: string | null }>([
    { case: 'a bank sender: only the time it asked', title: BANK, expected: at(5 * MIN) },
    { case: 'a person: nothing', title: 'Ravi Kumar', expected: null },
    { case: 'Gmail summary of several emails: nothing', title: '2 new messages', expected: null },
  ])('$case', async ({ title, expected }) => {
    const s = await setup();
    await s.services.mailSync.opened();
    s.listener.postGmail(title, at(5 * MIN));
    expect(await s.listener.takeGmailRequest()).toBe(expected);
    expect(await s.listener.takeGmailRequest()).toBeNull();
    const settings = JSON.stringify(await Promise.all((['mailFetch', 'backgroundFetch', 'emailQueue'] as const).map((k) => s.services.settings.get(k))));
    expect(settings).not.toContain('InstaAlerts');
  });
});

// Spec, settings: "faster email detection (on or off)". Notification access now also covers the
// Gmail app, for the trigger only. The listener watches Gmail only while it is on and a mailbox is connected.
describe('Faster email detection: what the listener is told', () => {
  it.each<{ case: string; on: boolean; mailboxes: Mailbox[]; expected: boolean }>([
    { case: 'on, a mailbox connected: watches Gmail', on: true, mailboxes: [mailbox('mb1')], expected: true },
    { case: 'off, a mailbox connected: does not', on: false, mailboxes: [mailbox('mb1')], expected: false },
    { case: 'on, no mailbox: does not', on: true, mailboxes: [], expected: false },
    { case: 'on, the only mailbox disconnected: does not', on: true, mailboxes: [mailbox('mb1', { state: 'needs-reconnect' })], expected: false },
    { case: 'on, one of two disconnected: watches Gmail', on: true, mailboxes: [mailbox('mb1', { state: 'needs-reconnect' }), mailbox('mb2')], expected: true },
  ])('$case', async ({ on, mailboxes, expected }) => {
    const s = await setup({ on, mailboxes });
    await s.services.mailSync.opened();
    expect(s.listener.gmailConfig).toEqual({ enabled: expected, senderNames: ['hdfc bank'] });
  });

  it.each<{ case: string; act: (s: Setup) => Promise<unknown>; expected: boolean }>([
    { case: 'turned on in Settings: watches at once', act: (s) => s.services.fasterEmail.setOn(true), expected: true },
    { case: 'turned off in Settings: stops at once', act: async (s) => { await s.services.fasterEmail.setOn(true); await s.services.fasterEmail.setOn(false); }, expected: false },
    { case: 'Remove the last mailbox: stops', act: async (s) => { await s.services.fasterEmail.setOn(true); await s.services.mailSync.remove('mb1'); }, expected: false },
    { case: 'Reset app: stops', act: async (s) => { await s.services.fasterEmail.setOn(true); await s.services.data.reset(); }, expected: false },
    {
      case: 'the only mailbox loses consent in a background fetch: stops',
      act: async (s) => { await s.services.fasterEmail.setOn(true); s.mail.loseConsent('mb1'); await s.services.mailSync.left(); await untilClosed(s, at(30 * MIN)); },
      expected: false,
    },
    { case: 'Reconnect after it lost consent: watches again', act: async (s) => { await s.services.fasterEmail.setOn(true); s.mail.loseConsent('mb1'); await s.services.mailSync.refresh(); await s.services.mailSync.reconnect('mb1'); }, expected: true },
  ])('$case', async ({ act, expected }) => {
    const s = await setup({ on: false });
    await act(s);
    expect(s.listener.gmailConfig.enabled).toBe(expected);
  });

  it('a request left from before Reset app fetches nothing after it', async () => {
    const s = await setup();
    await s.services.mailSync.opened();
    s.listener.postGmail(BANK, at(MIN));
    await s.services.data.reset();
    expect(await s.listener.takeGmailRequest()).toBeNull();
  });
});

// Settings > Payment detection and onboarding: the optional "Faster email detection" step.
describe('FasterEmailService.view', () => {
  it.each<{ case: string; on: boolean; access: PermissionState; mailboxes: Mailbox[]; expected: unknown }>([
    { case: 'off, a mailbox connected', on: false, access: 'granted', mailboxes: [mailbox('mb1')], expected: { show: true, on: false, needsAccess: false, status: 'Off' } },
    {
      case: 'on, Notification access granted', on: true, access: 'granted', mailboxes: [mailbox('mb1')],
      expected: { show: true, on: true, needsAccess: false, status: 'On. bapp checks within seconds of a Gmail notification from your bank.' },
    },
    {
      case: 'on, Notification access not turned on', on: true, access: 'undetermined', mailboxes: [mailbox('mb1')],
      expected: { show: true, on: true, needsAccess: true, status: 'Needs Notification access, so bapp can see the sender of a Gmail notification.' },
    },
    { case: 'off, access not turned on: nothing to ask yet', on: false, access: 'undetermined', mailboxes: [mailbox('mb1')], expected: { show: true, on: false, needsAccess: false, status: 'Off' } },
    { case: 'no mailbox: hidden', on: false, access: 'granted', mailboxes: [], expected: { show: false, on: false, needsAccess: false, status: 'Off' } },
    {
      case: 'only a disconnected mailbox: hidden', on: true, access: 'granted', mailboxes: [mailbox('mb1', { state: 'needs-reconnect' })],
      expected: { show: false, on: true, needsAccess: false, status: 'On. bapp checks within seconds of a Gmail notification from your bank.' },
    },
    { case: 'web or Expo Go, no listener: hidden', on: false, access: 'unavailable', mailboxes: [mailbox('mb1')], expected: { show: false, on: false, needsAccess: false, status: 'Off' } },
  ])('$case', async ({ on, access, mailboxes, expected }) => {
    const s = await setup({ on, access, mailboxes });
    expect(await s.services.fasterEmail.view()).toEqual(expected);
  });
});
