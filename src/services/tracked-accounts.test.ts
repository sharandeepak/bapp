import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { AccountVerdict, TrackedAccount, TrackedAccountState } from '@/types/accounts';
import type { InboxSms } from '@/types/payments';

import { movableClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { accountVerdict, trackedAccountsSection, type TrackedAccountsSectionView } from './tracked-accounts';

const SEEN = '2026-12-01T04:30:00.000Z';
const account = (bankId: string, last4: string, state: TrackedAccountState): TrackedAccount => ({ bankId, last4, state, firstSeenAt: SEEN });

// SPEC.md section 5, when it runs: tracked accounts apply to every signal that names an account.
// A tracked account passes, an ignored one is dropped, a new one is held. A signal with no account
// counts when one account at that bank is tracked, else it goes to To review. Until the first pick,
// every account counts.
describe('accountVerdict', () => {
  const MINE = account('hdfc', '1234', 'tracked');
  const PARENT = account('hdfc', '5678', 'ignored');
  const NEW = account('hdfc', '9999', 'undecided');
  const SECOND = account('hdfc', '2468', 'tracked');
  const SBI = account('sbi', '1111', 'tracked');

  it.each<{ case: string; bankId: string | null; last4: string | null; accounts: TrackedAccount[]; picked: boolean; expected: AccountVerdict }>([
    { case: 'tracked account counts', bankId: 'hdfc', last4: '1234', accounts: [MINE, PARENT], picked: true, expected: 'count' },
    { case: 'ignored account is dropped', bankId: 'hdfc', last4: '5678', accounts: [MINE, PARENT], picked: true, expected: 'drop' },
    { case: 'undecided account is held', bankId: 'hdfc', last4: '9999', accounts: [MINE, NEW], picked: true, expected: 'hold' },
    { case: 'an account never seen is held', bankId: 'hdfc', last4: '4444', accounts: [MINE], picked: true, expected: 'hold' },
    { case: 'same digits at another bank is another account: held', bankId: 'sbi', last4: '1234', accounts: [MINE], picked: true, expected: 'hold' },
    { case: 'no account, one tracked at that bank: counts', bankId: 'hdfc', last4: null, accounts: [MINE, PARENT, NEW], picked: true, expected: 'count' },
    { case: 'no account, two tracked at that bank: To review', bankId: 'hdfc', last4: null, accounts: [MINE, SECOND], picked: true, expected: 'review' },
    { case: 'no account, none tracked at that bank: To review', bankId: 'hdfc', last4: null, accounts: [PARENT, SBI], picked: true, expected: 'review' },
    { case: 'no account and no accounts at all: To review', bankId: 'hdfc', last4: null, accounts: [], picked: true, expected: 'review' },
    { case: 'no bank (a UPI notification): counts', bankId: null, last4: null, accounts: [PARENT], picked: true, expected: 'count' },
    { case: 'no bank but an account (unknown SMS header): counts', bankId: null, last4: '5678', accounts: [PARENT], picked: true, expected: 'count' },
    { case: 'before the pick, an ignored account still counts', bankId: 'hdfc', last4: '5678', accounts: [PARENT], picked: false, expected: 'count' },
    { case: 'before the pick, a new account counts', bankId: 'hdfc', last4: '4444', accounts: [], picked: false, expected: 'count' },
    { case: 'before the pick, no account with two tracked counts', bankId: 'hdfc', last4: null, accounts: [MINE, SECOND], picked: false, expected: 'count' },
  ])('$case', ({ bankId, last4, accounts, picked, expected }) => {
    expect(accountVerdict({ bankId, accountLast4: last4 }, accounts, picked)).toBe(expected);
  });
});

// SPEC.md section 8, Payment detection screen: tracked accounts, each with Track or Ignore. Section 5:
// until you first pick, every account counts, so the section asks for the pick instead.
describe('trackedAccountsSection', () => {
  const row = (state: TrackedAccountState) => ({ ...account('hdfc', '1234', state), label: 'HDFC Bank XX1234' });

  it.each<{ case: string; picked: boolean; states: TrackedAccountState[]; expected: TrackedAccountsSectionView }>([
    { case: 'not picked, no account: asks, not empty', picked: false, states: [], expected: { askPick: true, empty: false, accounts: [] } },
    {
      case: 'not picked, an account: asks, the row counts with no actions',
      picked: false,
      states: ['undecided'],
      expected: { askPick: true, empty: false, accounts: [{ ...row('undecided'), line: 'Counts until you pick', actions: [] }] },
    },
    {
      case: 'not picked, an ignored account still counts',
      picked: false,
      states: ['ignored'],
      expected: { askPick: true, empty: false, accounts: [{ ...row('ignored'), line: 'Counts until you pick', actions: [] }] },
    },
    { case: 'picked, no account: empty', picked: true, states: [], expected: { askPick: false, empty: true, accounts: [] } },
    {
      case: 'picked, tracked: offers Ignore',
      picked: true,
      states: ['tracked'],
      expected: { askPick: false, empty: false, accounts: [{ ...row('tracked'), line: 'Tracked: its debits count', actions: ['ignored'] }] },
    },
    {
      case: 'picked, ignored: offers Track',
      picked: true,
      states: ['ignored'],
      expected: { askPick: false, empty: false, accounts: [{ ...row('ignored'), line: 'Ignored: its debits are dropped', actions: ['tracked'] }] },
    },
    {
      case: 'picked, undecided: offers Track and Ignore',
      picked: true,
      states: ['undecided'],
      expected: { askPick: false, empty: false, accounts: [{ ...row('undecided'), line: 'Not answered: its debits wait', actions: ['tracked', 'ignored'] }] },
    },
  ])('$case', ({ picked, states, expected }) => {
    expect(trackedAccountsSection({ picked, accounts: states.map(row) })).toEqual(expected);
  });
});

// Seam 1: services on memory repositories. An existing install with "Read bank SMS" on.
const T0 = Date.parse('2026-12-14T05:00:00.000Z');
const MIN = 60_000;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const MONTH_START = '2026-11-30T18:30:00.000Z'; // 1 December, India time

/** An HDFC debit SMS from account `last4`, `ms` after T0, ₹200 to tea@okaxis with reference `ref`. */
const hdfcSms = (id: string, ms: number, last4: string, ref: string): InboxSms => ({
  id, sender: 'AX-HDFCBK', receivedAt: at(ms), body: `Rs.200.00 debited from a/c **${last4} on 14-12-26 to VPA tea@okaxis(UPI Ref No ${ref}). Not you? Call 18002586161`,
});

async function existingInstall(sms: InboxSms[] = [], smsEnabled = true) {
  const clock = movableClock(at(0));
  const smsInbox = new MemorySmsInboxRepository('granted');
  const repos = { ...memoryRepositories(), smsInbox };
  const services = createServices(repos, { clock, ids: sequentialIds() });
  await repos.settings.set('onboardedAt', '2026-11-01T00:00:00.000Z', at(0));
  await repos.settings.set('smsEnabled', smsEnabled, at(0));
  await repos.settings.set('lastSmsScanAt', at(-MIN), at(0));
  await repos.wallets.insert({ id: 'food', name: 'Food', icon: '*', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 100000, unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null }, at(0));
  await repos.merchants.upsert({ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' }, at(0));
  for (const m of sms) smsInbox.simulate(m);
  return { clock, smsInbox, repos, services };
}

const labels = (rows: { label: string; state: string }[]) => rows.map((r) => `${r.label} ${r.state}`);
const statuses = async (repos: ReturnType<typeof memoryRepositories>, ids: string[]) => Promise.all(ids.map(async (id) => `${id} ${(await repos.paymentSignals.get(id))?.status ?? 'none'}`));

// .scratch/bank-email/spec.md, stories 24 and 25: an existing user picks once, from the current month
// of SMS; every account counts until then.
describe('TrackedAccountsService: the first pick on an existing install', () => {
  it('lists the accounts in this month of SMS, not last month', async () => {
    const { services } = await existingInstall([
      hdfcSms('old', Date.parse('2026-11-30T18:29:59.000Z') - T0, '7777', '600000000000'),
      hdfcSms('s1', Date.parse(MONTH_START) - T0, '1234', '600000000001'),
      hdfcSms('s2', -2 * 24 * 60 * MIN, '5678', '600000000002'),
      { id: 'x', sender: '+919876543210', receivedAt: at(-MIN), body: 'Rs.200.00 debited from a/c **3333 via UPI' },
    ]);
    expect(await services.trackedAccounts.pickNeeded()).toBe(true);
    expect(labels(await services.trackedAccounts.pickList())).toEqual(['HDFC Bank XX1234 undecided', 'HDFC Bank XX5678 undecided']);
  });

  it.each<{ case: string; smsEnabled: boolean; picked: boolean; sms: InboxSms[]; expected: boolean }>([
    { case: 'SMS on with accounts this month: asks', smsEnabled: true, picked: false, sms: [hdfcSms('s1', -MIN, '1234', '600000000001')], expected: true },
    { case: 'no account found: does not ask', smsEnabled: true, picked: false, sms: [], expected: false },
    { case: 'SMS off: the inbox is not read, nothing to ask', smsEnabled: false, picked: false, sms: [hdfcSms('s1', -MIN, '1234', '600000000001')], expected: false },
    { case: 'picked before: asks once only', smsEnabled: true, picked: true, sms: [hdfcSms('s1', -MIN, '1234', '600000000001')], expected: false },
  ])('pickNeeded: $case', async ({ smsEnabled, picked, sms, expected }) => {
    const { repos, services } = await existingInstall(sms, smsEnabled);
    await repos.settings.set('trackedAccountsPicked', picked, at(0));
    expect(await services.trackedAccounts.pickNeeded()).toBe(expected);
  });

  it('every account counts until the pick, then the pick applies to SMS', async () => {
    const { clock, smsInbox, repos, services } = await existingInstall();
    smsInbox.simulate(hdfcSms('s1', 0, '1234', '600000000001'));
    smsInbox.simulate(hdfcSms('s2', MIN, '5678', '600000000002'));
    clock.set(at(2 * MIN));
    const before = await services.sms.scanAndMatch();
    expect(before.added.map((e) => e.smsId)).toEqual(['s1', 's2']);
    expect(labels(await services.trackedAccounts.pickList())).toEqual(['HDFC Bank XX1234 undecided', 'HDFC Bank XX5678 undecided']);

    await services.trackedAccounts.pick([{ bankId: 'hdfc', last4: '1234' }]);
    expect(await services.trackedAccounts.pickNeeded()).toBe(false);
    expect(labels((await services.trackedAccounts.view()).accounts)).toEqual(['HDFC Bank XX1234 tracked', 'HDFC Bank XX5678 ignored']);

    smsInbox.simulate(hdfcSms('s3', 3 * MIN, '1234', '600000000003'));
    smsInbox.simulate(hdfcSms('s4', 4 * MIN, '5678', '600000000004'));
    smsInbox.simulate(hdfcSms('s5', 5 * MIN, '4444', '600000000005'));
    clock.set(at(6 * MIN));
    const after = await services.sms.scanAndMatch();
    expect(after.added.map((e) => e.smsId)).toEqual(['s3']);
    expect(await statuses(repos, ['s1', 's2', 's3', 's4', 's5'])).toEqual(['s1 assigned', 's2 assigned', 's3 assigned', 's4 ignored', 's5 held']);
    expect(labels(await services.trackedAccounts.undecided())).toEqual(['HDFC Bank XX4444 undecided']);
  });

  // SPEC.md section 8, Reset app: tracked accounts are deleted, so the next pick lists this month again.
  it('after Reset app, the pick reads this month of SMS again', async () => {
    const { repos, services } = await existingInstall([hdfcSms('s1', -MIN, '1234', '600000000001')]);
    expect(labels(await services.trackedAccounts.pickList())).toEqual(['HDFC Bank XX1234 undecided']);
    await services.data.reset();
    // Onboarding again turns "Read bank SMS" back on.
    await repos.settings.set('smsEnabled', true, at(0));
    expect(await services.trackedAccounts.pickNeeded()).toBe(true);
    expect(labels(await services.trackedAccounts.pickList())).toEqual(['HDFC Bank XX1234 undecided']);
  });

  // Ticket 16, card rule 6: the card reads the pick at once, so an ignored account's next SMS opens no card.
  it('the pick reaches the card state', async () => {
    const { repos, services } = await existingInstall([hdfcSms('s1', -MIN, '1234', '600000000001'), hdfcSms('s2', -MIN, '5678', '600000000002')]);
    await services.trackedAccounts.pickList();
    await services.trackedAccounts.pick([{ bankId: 'hdfc', last4: '1234' }]);
    expect(repos.walletCard.published?.accounts).toEqual({
      picked: true,
      list: [{ bankId: 'hdfc', last4: '1234', state: 'tracked' }, { bankId: 'hdfc', last4: '5678', state: 'ignored' }],
    });
  });

  it('the pick leaves an account found after the list was shown undecided', async () => {
    const { clock, smsInbox, services } = await existingInstall([hdfcSms('s1', -MIN, '1234', '600000000001')]);
    const shown = await services.trackedAccounts.pickList();
    smsInbox.simulate(hdfcSms('s2', 0, '5678', '600000000002'));
    clock.set(at(MIN));
    await services.sms.scanAndMatch();
    await services.trackedAccounts.pick(shown.filter((a) => a.last4 === '1234'), shown);
    expect(labels((await services.trackedAccounts.view()).accounts)).toEqual(['HDFC Bank XX1234 tracked', 'HDFC Bank XX5678 undecided']);
  });
});

// .scratch/bank-email/spec.md, story 22: change which accounts are tracked in Settings.
describe('TrackedAccountsService.setState', () => {
  it.each<{ case: string; from: TrackedAccountState; to: 'tracked' | 'ignored'; expected: string }>([
    { case: 'ignore a tracked account', from: 'tracked', to: 'ignored', expected: 'HDFC Bank XX1234 ignored' },
    { case: 'track an ignored account', from: 'ignored', to: 'tracked', expected: 'HDFC Bank XX1234 tracked' },
    { case: 'answer an undecided account', from: 'undecided', to: 'tracked', expected: 'HDFC Bank XX1234 tracked' },
  ])('$case', async ({ from, to, expected }) => {
    const { repos, services } = await existingInstall();
    await repos.trackedAccounts.setStates([{ bankId: 'hdfc', last4: '1234', state: from }], at(0));
    const events: string[] = [];
    services.events.subscribe((e) => events.push(e.type));
    await services.trackedAccounts.setState({ bankId: 'hdfc', last4: '1234' }, to);
    expect(labels((await services.trackedAccounts.view()).accounts)).toEqual([expected]);
    expect(events).toEqual(['accounts-changed']);
  });

  it('an ignored account tracked again: its next debit counts', async () => {
    const { clock, smsInbox, repos, services } = await existingInstall();
    await services.trackedAccounts.pick([]);
    await repos.trackedAccounts.setStates([{ bankId: 'hdfc', last4: '5678', state: 'ignored' }], at(0));
    await services.trackedAccounts.setState({ bankId: 'hdfc', last4: '5678' }, 'tracked');
    smsInbox.simulate(hdfcSms('s1', 0, '5678', '600000000001'));
    clock.set(at(MIN));
    expect((await services.sms.scanAndMatch()).added.map((e) => e.smsId)).toEqual(['s1']);
  });
});

// SPEC.md section 5, tracked accounts: a notification for the same payment as an ignored or held
// debit pairs with it and is not counted either, even when it was read first and waits in To review.
describe('TrackedAccountsService: a notification for a debit from an ignored or undecided account', () => {
  it.each<{ case: string; state: TrackedAccountState; expected: string[] }>([
    { case: 'ignored: both ignored, To review empty', state: 'ignored', expected: ['n-1 ignored', 's1 ignored'] },
    { case: 'undecided: both held, To review empty', state: 'undecided', expected: ['n-1 held', 's1 held'] },
  ])('$case', async ({ state, expected }) => {
    const { clock, smsInbox, repos, services } = await existingInstall();
    const notifications = new MemoryPaymentNotificationsRepository('granted');
    const withNotifications = { ...repos, paymentNotifications: notifications };
    const app = createServices(withNotifications, { clock, ids: sequentialIds() });
    await repos.settings.set('notificationsEnabled', true, at(0));
    await repos.settings.set('upiApps', ['gpay'], at(0));
    await services.trackedAccounts.pick([]);
    await repos.trackedAccounts.setStates([{ bankId: 'hdfc', last4: '5678', state }], at(0));

    notifications.simulate({ id: 'n-1', app: 'gpay', postedAt: at(0), amount: 20000, payeeUpiId: null, payeeName: 'Ravi', upiRef: null }, null);
    clock.set(at(MIN));
    await app.sms.scanAndMatch();
    expect((await app.review.listUnassigned()).map((s) => s.id)).toEqual(['n-1']);

    const events: string[] = [];
    app.events.subscribe((e) => events.push(e.type));
    smsInbox.simulate({ id: 's1', sender: 'AX-HDFCBK', receivedAt: at(MIN), body: 'Sent Rs.200.00\nFrom HDFC Bank A/C *5678\nTo RAVI\nOn 14/12/26\nRef 600000000009\nNot You? SMS BLOCK UPI to 7308080808' });
    clock.set(at(2 * MIN));
    const result = await app.sms.scanAndMatch();
    expect(result.added).toEqual([]);
    expect(await statuses(repos, ['n-1', 's1'])).toEqual(expected);
    expect(await app.review.listUnassigned()).toEqual([]);
    expect(events).toContain('review-changed');
  });
});
