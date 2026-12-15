// SPEC.md section 5, new account found, and .scratch/bank-email/spec.md stories 17 to 21: a debit
// from an account bapp has not seen is held. bapp asks once with a phone notification, and the
// question stays in Settings. Track places the held debits as stale debits, Ignore drops them.
// Seam 1: services on memory repositories.
import { entry } from '@/repositories/entries/contract';
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { MemoryPhoneNotificationsRepository } from '@/repositories/phone-notifications/memory';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { AccountKey } from '@/types/accounts';
import type { PermissionState } from '@/types/device';
import type { Entry } from '@/types/ledger';
import type { CardChoice, InboxSms } from '@/types/payments';

import { movableClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { accountQuestionText } from './tracked-accounts';

const T0 = Date.parse('2026-12-14T05:00:00.000Z');
const MIN = 60_000;
const at = (ms: number) => new Date(T0 + ms).toISOString();

const MINE: AccountKey = { bankId: 'hdfc', last4: '1234' };
const NEW: AccountKey = { bankId: 'hdfc', last4: '5678' };

/** An HDFC debit SMS from account `last4`, `ms` after T0, ₹200 to `payee`, reference `ref`. */
const hdfcSms = (id: string, ms: number, last4: string, ref: string, payee = 'tea@okaxis'): InboxSms => ({
  id, sender: 'AX-HDFCBK', receivedAt: at(ms), body: `Rs.200.00 debited from a/c **${last4} on 14-12-26 to VPA ${payee}(UPI Ref No ${ref}). Not you? Call 18002586161`,
});

const WALLET = { icon: '*', colorKey: 'lavender', monthlyAmount: 100000, unusedMoney: 'expire', period: 'monthly', isSystem: false, archivedAt: null } as const;

/**
 * An install that picked HDFC XX1234 to track, with "Read bank SMS" and UPI notifications on, a
 * Food and a Travel wallet, and tea@okaxis remembered for Food. `permission` is the phone's
 * notification permission and `onRequest` the answer to Android's prompt.
 */
async function pickedInstall(permission: PermissionState = 'granted', onRequest: PermissionState = 'granted') {
  const clock = movableClock(at(0));
  const smsInbox = new MemorySmsInboxRepository('granted');
  const notifications = new MemoryPaymentNotificationsRepository('granted');
  const phone = new MemoryPhoneNotificationsRepository(permission, onRequest);
  const mail = new MemoryMailRepository([{ id: 'mb1', address: 'me@example.com', state: 'connected', connectedAt: '2026-12-01T00:00:00.000Z' }]);
  const repos = { ...memoryRepositories(), smsInbox, paymentNotifications: notifications, phoneNotifications: phone, mail };
  const services = createServices(repos, { clock, ids: sequentialIds() });
  await repos.settings.set('onboardedAt', '2026-11-01T00:00:00.000Z', at(0));
  await repos.settings.set('smsEnabled', true, at(0));
  await repos.settings.set('notificationsEnabled', true, at(0));
  await repos.settings.set('upiApps', ['gpay'], at(0));
  await repos.settings.set('lastSmsScanAt', at(-MIN), at(0));
  await repos.wallets.insert({ ...WALLET, id: 'food', name: 'Food', categoryTag: 'food', sortOrder: 0 }, at(0));
  await repos.wallets.insert({ ...WALLET, id: 'travel', name: 'Travel', categoryTag: 'travel', sortOrder: 1 }, at(0));
  await repos.merchants.upsert({ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' }, at(0));
  await repos.trackedAccounts.noteSeen([MINE], at(0));
  await services.trackedAccounts.pick([MINE]);
  /** Reads `messages` in one scan at `ms`. */
  const scanAt = async (ms: number, ...messages: InboxSms[]) => {
    for (const m of messages) smsInbox.simulate(m);
    clock.set(at(ms));
    return services.sms.scanAndMatch();
  };
  return { clock, smsInbox, notifications, phone, mail, repos, services, scanAt };
}

type Install = Awaited<ReturnType<typeof pickedInstall>>;

const statuses = async ({ repos }: Install, ids: string[]) => Promise.all(ids.map(async (id) => `${id} ${(await repos.paymentSignals.get(id))?.status ?? 'none'}`));

/** Every debit entry, as `wallet amount status verification source`. */
async function debits({ repos }: Install): Promise<string[]> {
  const page = await repos.entries.list({ direction: 'out', limit: 50 });
  return page.items.map((e: Entry) => `${e.walletId} ${e.amount} ${e.status} ${e.verification} ${e.source}`).sort();
}

const reviewIds = async ({ services }: Install) => (await services.review.listUnassigned()).map((s) => s.id);

// Story 18: debits from a new account wait until you answer, counted nowhere.
describe('a debit from a new account is held', () => {
  it('no entry, nothing in To review, and the account waits for an answer', async () => {
    const app = await pickedInstall();
    const result = await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    expect(result.added).toEqual([]);
    expect(result.held.map((s) => s.id)).toEqual(['s1']);
    expect(await debits(app)).toEqual([]);
    expect(await reviewIds(app)).toEqual([]);
    expect((await app.services.trackedAccounts.undecided()).map((a) => a.label)).toEqual(['HDFC Bank XX5678']);
  });
});

// Story 19, SPEC.md section 5: Track places held debits as stale debits. A held debit still meets
// the bapp payment it belongs to first, so a payment is never counted twice. It never opens or uses
// a wallet card.
describe('TrackedAccountsService.setState: Track places held debits', () => {
  it.each<{ case: string; payee: string; setup?: (app: Install) => Promise<void>; expected: { debits: string[]; review: string[]; s1: string } }>([
    { case: 'a remembered payee goes to its wallet', payee: 'tea@okaxis', expected: { debits: ['food 20000 confirmed sms sms'], review: [], s1: 's1 assigned' } },
    { case: 'a known brand goes to its wallet', payee: 'swiggy@icici', expected: { debits: ['food 20000 confirmed sms sms'], review: [], s1: 's1 assigned' } },
    { case: 'an unknown payee goes to To review', payee: 'ravi@okicici', expected: { debits: [], review: ['s1'], s1: 's1 unassigned' } },
    {
      case: 'a card choice made for it is not used: it is a stale debit',
      payee: 'ravi@okicici',
      setup: async ({ repos }) => repos.walletCard.addChoice(choice('travel')),
      expected: { debits: [], review: ['s1'], s1: 's1 unassigned' },
    },
    {
      case: 'a bapp payment still pending is confirmed by it, no second entry',
      payee: 'tea@okaxis',
      setup: async ({ repos }) => repos.entries.insert(bappPayment('pending', null), at(0)),
      expected: { debits: ['food 20000 confirmed sms qr'], review: [], s1: 's1 matched' },
    },
    {
      case: 'a bapp payment auto-confirmed meanwhile is raised to SMS, no second entry',
      payee: 'tea@okaxis',
      setup: async ({ repos }) => repos.entries.insert(bappPayment('confirmed', 'auto'), at(0)),
      expected: { debits: ['food 20000 confirmed sms qr'], review: [], s1: 's1 matched' },
    },
  ])('$case', async ({ payee, setup, expected }) => {
    const app = await pickedInstall();
    await setup?.(app);
    await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001', payee));
    await app.services.trackedAccounts.setState(NEW, 'tracked');
    expect(await debits(app)).toEqual(expected.debits);
    expect(await reviewIds(app)).toEqual(expected.review);
    expect(await statuses(app, ['s1'])).toEqual([expected.s1]);
    expect(await app.services.trackedAccounts.undecided()).toEqual([]);
  });

  // Duplicate rule, one signal per source: a notification held with s1 is s1's payment. A debit of
  // the same account and amount read later (s2, an SMS that came late) is its own payment, even
  // though it arrived before s1, so Track places it first.
  it.each<{ case: string; state: 'tracked' | 'ignored'; expected: { debits: string[]; signals: string[] } }>([
    {
      case: 'Track: s1 joins the notification, s2 makes its own entry',
      state: 'tracked',
      expected: { debits: ['food 20000 confirmed sms notification', 'food 20000 confirmed sms sms'], signals: ['n-1 assigned', 's1 matched', 's2 assigned'] },
    },
    { case: 'Ignore: all three are dropped', state: 'ignored', expected: { debits: [], signals: ['n-1 ignored', 's1 ignored', 's2 ignored'] } },
  ])('a late debit of the same amount: $case', async ({ state, expected }) => {
    const app = await pickedInstall();
    app.notifications.simulate({ id: 'n-1', app: 'gpay', postedAt: at(0), amount: 20000, payeeUpiId: null, payeeName: 'Tea', upiRef: null }, null);
    await app.scanAt(MIN / 2);
    await app.scanAt(2 * MIN, hdfcSms('s1', MIN, NEW.last4, '600000000001'));
    await app.scanAt(3 * MIN, hdfcSms('s2', 50_000, NEW.last4, '600000000002'));
    expect(await statuses(app, ['n-1', 's1', 's2'])).toEqual(['n-1 held', 's1 held', 's2 held']);

    await app.services.trackedAccounts.setState(NEW, state);
    expect(await debits(app)).toEqual(expected.debits);
    expect(await statuses(app, ['n-1', 's1', 's2'])).toEqual(expected.signals);
    expect(await app.repos.paymentSignals.listByStatus('held')).toEqual([]);
  });

  it('only the answered account is placed; another new account stays held', async () => {
    const app = await pickedInstall();
    await app.scanAt(2 * MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'), hdfcSms('s2', MIN, '9999', '600000000002'));
    await app.services.trackedAccounts.setState(NEW, 'tracked');
    expect(await statuses(app, ['s1', 's2'])).toEqual(['s1 assigned', 's2 held']);
    expect((await app.services.trackedAccounts.undecided()).map((a) => a.label)).toEqual(['HDFC Bank XX9999']);
  });

  it.each<{ case: string; answers: ('tracked' | 'ignored')[]; held: boolean; expected: { debits: string[]; state: string } }>([
    { case: 'Track twice: placed once', answers: ['tracked', 'tracked'], held: true, expected: { debits: ['food 20000 confirmed sms sms'], state: 'tracked' } },
    { case: 'Track, then Ignore in Settings: the placed debit stays', answers: ['tracked', 'ignored'], held: true, expected: { debits: ['food 20000 confirmed sms sms'], state: 'ignored' } },
    { case: 'no held debit: only the state changes', answers: ['tracked'], held: false, expected: { debits: [], state: 'tracked' } },
  ])('$case', async ({ answers, held, expected }) => {
    const app = await pickedInstall();
    if (held) await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    else await app.repos.trackedAccounts.noteSeen([NEW], at(0));
    for (const state of answers) await app.services.trackedAccounts.setState(NEW, state);
    expect(await debits(app)).toEqual(expected.debits);
    expect((await app.repos.trackedAccounts.list()).find((a) => a.last4 === NEW.last4)?.state).toBe(expected.state);
  });

  it('the account is tracked: its next debit counts', async () => {
    const app = await pickedInstall();
    await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    await app.services.trackedAccounts.setState(NEW, 'tracked');
    const next = await app.scanAt(3 * MIN, hdfcSms('s2', 2 * MIN, NEW.last4, '600000000002'));
    expect(next.added.map((e) => e.smsId)).toEqual(['s2']);
  });

  it('tells screens: entries, To review and accounts changed', async () => {
    const app = await pickedInstall();
    await app.scanAt(2 * MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'), hdfcSms('s2', MIN, NEW.last4, '600000000002', 'ravi@okicici'));
    const events: string[] = [];
    app.services.events.subscribe((e) => events.push(e.type));
    await app.services.trackedAccounts.setState(NEW, 'tracked');
    expect(events.sort()).toEqual(['accounts-changed', 'entries-changed', 'review-changed']);
  });
});

// Ticket 09 follow-up: a held debit and a UPI notification for the same payment are one payment.
describe('Track: a held debit paired with a UPI notification makes one entry', () => {
  /** The GPay notification for the ₹200 payment, `ms` after T0. With no payee UPI ID bapp cannot place it alone. */
  const gpay = (app: Install, ms: number, payeeUpiId: string | null = null) =>
    app.notifications.simulate({ id: 'n-1', app: 'gpay', postedAt: at(ms), amount: 20000, payeeUpiId, payeeName: 'Tea', upiRef: null }, null);

  it.each<{ case: string; order: 'notification-first' | 'sms-first'; known: boolean; expected: { debits: string[]; review: string[]; signals: string[] } }>([
    {
      case: 'notification read first, held with the SMS: one entry by memory',
      order: 'notification-first',
      known: true,
      expected: { debits: ['food 20000 confirmed sms notification'], review: [], signals: ['n-1 assigned', 's1 matched'] },
    },
    {
      case: 'notification read after the held SMS: one entry by memory',
      order: 'sms-first',
      known: true,
      expected: { debits: ['food 20000 confirmed sms sms'], review: [], signals: ['n-1 matched', 's1 assigned'] },
    },
    {
      case: 'unknown payee: one row in To review',
      order: 'notification-first',
      known: false,
      expected: { debits: [], review: ['n-1'], signals: ['n-1 unassigned', 's1 matched'] },
    },
  ])('$case', async ({ order, known, expected }) => {
    const app = await pickedInstall();
    const sms = hdfcSms('s1', MIN, NEW.last4, '600000000001', known ? 'tea@okaxis' : 'ravi@okicici');
    if (order === 'notification-first') {
      gpay(app, 0);
      await app.scanAt(MIN / 2);
      await app.scanAt(2 * MIN, sms);
    } else {
      await app.scanAt(2 * MIN, sms);
      gpay(app, 2 * MIN);
      await app.scanAt(3 * MIN);
    }
    expect(await debits(app)).toEqual([]);
    expect(await reviewIds(app)).toEqual([]);

    await app.services.trackedAccounts.setState(NEW, 'tracked');
    expect(await debits(app)).toEqual(expected.debits);
    expect(await reviewIds(app)).toEqual(expected.review);
    expect(await statuses(app, ['n-1', 's1'])).toEqual(expected.signals);
  });

  // Both signals of the one payment link to each other and to its one entry, as a scan would leave them.
  it.each<{ case: string; order: 'notification-first' | 'sms-first'; known: boolean; expected: { n1: string; s1: string } }>([
    { case: 'notification first, known payee', order: 'notification-first', known: true, expected: { n1: 'n-1 entry paired s1', s1: 's1 entry paired n-1' } },
    { case: 'SMS first, known payee', order: 'sms-first', known: true, expected: { n1: 'n-1 entry paired s1', s1: 's1 entry paired n-1' } },
    { case: 'notification first, unknown payee', order: 'notification-first', known: false, expected: { n1: 'n-1 none paired s1', s1: 's1 none paired n-1' } },
    { case: 'SMS first, unknown payee', order: 'sms-first', known: false, expected: { n1: 'n-1 none paired s1', s1: 's1 none paired n-1' } },
  ])('links after Track: $case', async ({ order, known, expected }) => {
    const app = await pickedInstall();
    const sms = hdfcSms('s1', MIN, NEW.last4, '600000000001', known ? 'tea@okaxis' : 'ravi@okicici');
    if (order === 'notification-first') {
      gpay(app, 0);
      await app.scanAt(MIN / 2);
      await app.scanAt(2 * MIN, sms);
    } else {
      await app.scanAt(2 * MIN, sms);
      gpay(app, 2 * MIN);
      await app.scanAt(3 * MIN);
    }
    await app.services.trackedAccounts.setState(NEW, 'tracked');
    const page = await app.repos.entries.list({ direction: 'out', limit: 50 });
    const link = async (id: string) => {
      const s = await app.repos.paymentSignals.get(id);
      const entry = s?.entryId == null ? 'none' : page.items.some((e) => e.id === s.entryId) ? 'entry' : `missing ${s.entryId}`;
      return `${id} ${entry} paired ${s?.pairedId ?? 'none'}`;
    };
    expect([await link('n-1'), await link('s1')]).toEqual([expected.n1, expected.s1]);
    expect(await app.repos.paymentSignals.listByStatus('held')).toEqual([]);
  });

  it('a notification placed before the SMS was held keeps its one entry, raised to SMS', async () => {
    const app = await pickedInstall();
    gpay(app, 0, 'tea@okaxis');
    await app.scanAt(MIN / 2);
    expect(await debits(app)).toEqual(['food 20000 confirmed notification notification']);
    await app.scanAt(2 * MIN, hdfcSms('s1', MIN, NEW.last4, '600000000001'));
    await app.services.trackedAccounts.setState(NEW, 'tracked');
    expect(await debits(app)).toEqual(['food 20000 confirmed sms notification']);
    expect(await statuses(app, ['n-1', 's1'])).toEqual(['n-1 assigned', 's1 matched']);
  });
});

// Ticket 11: a payment has up to three signals. A third that joined a held payment (here a bank
// email naming no account, which counts because HDFC has one tracked account) is saved matched with
// no entry. The answer settles the whole linked payment: Track places all three on one entry,
// Ignore drops all three.
describe('setState: a third signal that joined a held payment goes with it', () => {
  it.each<{ case: string; state: 'tracked' | 'ignored'; expected: { debits: string[]; signals: string[] } }>([
    {
      case: 'Track: all three signals carry the one entry',
      state: 'tracked',
      expected: { debits: ['food 20000 confirmed sms notification'], signals: ['e-mb1-m1 matched entry', 'n-1 assigned entry', 's1 matched entry'] },
    },
    {
      case: 'Ignore: all three are dropped',
      state: 'ignored',
      expected: { debits: [], signals: ['e-mb1-m1 ignored none', 'n-1 ignored none', 's1 ignored none'] },
    },
  ])('$case', async ({ state, expected }) => {
    const app = await pickedInstall();
    app.notifications.simulate({ id: 'n-1', app: 'gpay', postedAt: at(0), amount: 20000, payeeUpiId: null, payeeName: 'Tea', upiRef: null }, null);
    await app.scanAt(MIN / 2);
    await app.scanAt(2 * MIN, hdfcSms('s1', MIN, NEW.last4, '600000000001'));
    app.mail.deliver('mb1', {
      id: 'm1', from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: 'You have done a UPI txn. Check details!',
      body: 'Dear Customer,\n\nRs.200.00 has been debited to VPA tea@okaxis TEA on 14-12-26. Your UPI transaction reference number is 600000000001.\n\nWarm Regards,\nHDFC Bank',
      sentAt: at(90_000), receivedAt: at(90_000),
    });
    app.clock.set(at(3 * MIN));
    await app.services.mailSync.refresh();
    const signal = async (id: string) => {
      const s = await app.repos.paymentSignals.get(id);
      const live = s?.entryId != null && (await app.repos.entries.get(s.entryId)) !== null;
      return `${id} ${s?.status ?? 'none'} ${live ? 'entry' : 'none'}`;
    };
    expect([await signal('e-mb1-m1'), await signal('n-1'), await signal('s1')]).toEqual(['e-mb1-m1 matched none', 'n-1 held none', 's1 held none']);

    await app.services.trackedAccounts.setState(NEW, state);
    expect(await debits(app)).toEqual(expected.debits);
    expect(await reviewIds(app)).toEqual([]);
    expect([await signal('e-mb1-m1'), await signal('n-1'), await signal('s1')]).toEqual(expected.signals);
    expect(await app.repos.paymentSignals.listByStatus('held')).toEqual([]);
  });

  /** The HDFC alert email for the ₹200 payment with reference `ref`, `ms` after T0, read by a fetch at `ms + 10 s`. */
  const email = async (app: Install, id: string, ms: number, ref: string, payee = 'tea@okaxis') => {
    app.mail.deliver('mb1', {
      id, from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: 'You have done a UPI txn. Check details!',
      body: `Dear Customer,\n\nRs.200.00 has been debited to VPA ${payee} TEA on 14-12-26. Your UPI transaction reference number is ${ref}.\n\nWarm Regards,\nHDFC Bank`,
      sentAt: at(ms), receivedAt: at(ms),
    });
    app.clock.set(at(ms + 10_000));
    await app.services.mailSync.refresh();
  };
  const signal = async (app: Install, id: string) => {
    const s = await app.repos.paymentSignals.get(id);
    const live = s?.entryId != null && (await app.repos.entries.get(s.entryId)) !== null;
    return `${id} ${s?.status ?? 'none'} ${live ? 'entry' : 'none'}`;
  };

  // SPEC.md section 5: a signal placed before the debit was held keeps its entry, here two of them.
  it.each<{ case: string; state: 'tracked' | 'ignored'; expected: { debits: string[]; signals: string[] } }>([
    {
      case: 'Track: the held SMS joins the entry the notification and email share',
      state: 'tracked',
      expected: { debits: ['food 20000 confirmed email notification'], signals: ['e-mb1-m1 matched entry', 'n-1 assigned entry', 's1 matched entry'] },
    },
    {
      case: 'Ignore: only the held SMS is dropped; the placed two keep their entry',
      state: 'ignored',
      expected: { debits: ['food 20000 confirmed email notification'], signals: ['e-mb1-m1 matched entry', 'n-1 assigned entry', 's1 ignored none'] },
    },
  ])('two placed signals: $case', async ({ state, expected }) => {
    const app = await pickedInstall();
    app.notifications.simulate({ id: 'n-1', app: 'gpay', postedAt: at(0), amount: 20000, payeeUpiId: 'tea@okaxis', payeeName: 'Tea', upiRef: null }, null);
    await app.scanAt(MIN / 4);
    await email(app, 'm1', MIN / 2, '600000000001');
    await app.scanAt(2 * MIN, hdfcSms('s1', MIN, NEW.last4, '600000000001'));
    expect([await signal(app, 'e-mb1-m1'), await signal(app, 'n-1'), await signal(app, 's1')]).toEqual(['e-mb1-m1 matched entry', 'n-1 assigned entry', 's1 held none']);

    await app.services.trackedAccounts.setState(NEW, state);
    expect(await debits(app)).toEqual(expected.debits);
    expect([await signal(app, 'e-mb1-m1'), await signal(app, 'n-1'), await signal(app, 's1')]).toEqual(expected.signals);
    expect(await app.repos.paymentSignals.listByStatus('held')).toEqual([]);
  });

  // Only the answered account's payments settle: another new account's held payment, with a third
  // signal joined to it, stays as it was.
  it.each<{ case: string; state: 'tracked' | 'ignored'; expected: string[] }>([
    { case: 'Track', state: 'tracked', expected: ['e-mb1-m2 matched none', 's1 assigned entry', 's2 held none'] },
    { case: 'Ignore', state: 'ignored', expected: ['e-mb1-m2 matched none', 's1 ignored none', 's2 held none'] },
  ])('another account held payment stays held: $case', async ({ state, expected }) => {
    const app = await pickedInstall();
    await app.scanAt(2 * MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'), hdfcSms('s2', MIN, '9999', '600000000002', 'ravi@okicici'));
    await email(app, 'm2', MIN + 20_000, '600000000002', 'ravi@okicici');
    expect([await signal(app, 'e-mb1-m2'), await signal(app, 's1'), await signal(app, 's2')]).toEqual(['e-mb1-m2 matched none', 's1 held none', 's2 held none']);

    await app.services.trackedAccounts.setState(NEW, state);
    expect([await signal(app, 'e-mb1-m2'), await signal(app, 's1'), await signal(app, 's2')]).toEqual(expected);
  });

  // Duplicate rule: a notification you marked Not a spend is the same payment as the held SMS, so
  // Track adds nothing for it, and Ignore leaves the ignored notification as it is.
  it.each<{ case: string; state: 'tracked' | 'ignored'; expected: { debits: string[]; signals: string[] } }>([
    { case: 'Track', state: 'tracked', expected: { debits: [], signals: ['n-1 ignored none', 's1 matched none'] } },
    { case: 'Ignore', state: 'ignored', expected: { debits: [], signals: ['n-1 ignored none', 's1 ignored none'] } },
  ])('a member you marked Not a spend: $case', async ({ state, expected }) => {
    const app = await pickedInstall();
    app.notifications.simulate({ id: 'n-1', app: 'gpay', postedAt: at(0), amount: 20000, payeeUpiId: null, payeeName: 'Tea', upiRef: null }, null);
    await app.scanAt(MIN / 2);
    await app.services.review.ignore('n-1');
    await app.scanAt(2 * MIN, hdfcSms('s1', MIN, NEW.last4, '600000000001'));
    expect([await signal(app, 'n-1'), await signal(app, 's1')]).toEqual(['n-1 ignored none', 's1 held none']);

    await app.services.trackedAccounts.setState(NEW, state);
    expect(await debits(app)).toEqual(expected.debits);
    expect(await reviewIds(app)).toEqual([]);
    expect([await signal(app, 'n-1'), await signal(app, 's1')]).toEqual(expected.signals);
    expect(await app.repos.paymentSignals.listByStatus('held')).toEqual([]);
  });

  // SPEC.md section 12: a write that fails part way loses no signal; answering again settles the rest.
  it.each<{ case: string; state: 'tracked' | 'ignored'; failOn: 'pair' | 'update'; failAt: number; expected: string[] }>([
    { case: 'Track, the SMS write fails', state: 'tracked', failOn: 'pair', failAt: 1, expected: ['e-mb1-m1 matched entry', 'n-1 assigned entry', 's1 matched entry'] },
    { case: 'Track, the email write fails', state: 'tracked', failOn: 'pair', failAt: 2, expected: ['e-mb1-m1 matched entry', 'n-1 assigned entry', 's1 matched entry'] },
    { case: 'Ignore, the second write fails', state: 'ignored', failOn: 'update', failAt: 2, expected: ['e-mb1-m1 ignored none', 'n-1 ignored none', 's1 ignored none'] },
    { case: 'Ignore, the last write fails', state: 'ignored', failOn: 'update', failAt: 3, expected: ['e-mb1-m1 ignored none', 'n-1 ignored none', 's1 ignored none'] },
  ])('three signals, $case; answering again settles the rest', async ({ state, failOn, failAt, expected }) => {
    const app = await pickedInstall();
    app.notifications.simulate({ id: 'n-1', app: 'gpay', postedAt: at(0), amount: 20000, payeeUpiId: null, payeeName: 'Tea', upiRef: null }, null);
    await app.scanAt(MIN / 2);
    await app.scanAt(2 * MIN, hdfcSms('s1', MIN, NEW.last4, '600000000001'));
    await email(app, 'm1', 90_000, '600000000001');
    const signals = app.repos.paymentSignals;
    const real = signals[failOn].bind(signals) as (...args: unknown[]) => Promise<unknown>;
    let calls = 0;
    const write = jest.spyOn(signals, failOn).mockImplementation((async (...args: unknown[]) => {
      calls += 1;
      if (calls === failAt) throw new Error('disk full');
      return real(...args);
    }) as never);
    await expect(app.services.trackedAccounts.setState(NEW, state)).rejects.toThrow('disk full');
    write.mockRestore();
    if (state === 'ignored') expect(await signal(app, 's1')).toBe('s1 held none');
    await app.services.trackedAccounts.setState(NEW, state);
    expect([await signal(app, 'e-mb1-m1'), await signal(app, 'n-1'), await signal(app, 's1')]).toEqual(expected);
    expect(await debits(app)).toEqual(state === 'tracked' ? ['food 20000 confirmed sms notification'] : []);
    expect(await app.repos.paymentSignals.listByStatus('held')).toEqual([]);
  });
});

// Story 20: Ignore drops held debits and every later debit from that account.
describe('TrackedAccountsService.setState: Ignore drops held debits', () => {
  it('held debits and their held notification are ignored; nothing is counted', async () => {
    const app = await pickedInstall();
    app.notifications.simulate({ id: 'n-1', app: 'gpay', postedAt: at(0), amount: 20000, payeeUpiId: null, payeeName: 'Tea', upiRef: null }, null);
    await app.scanAt(MIN / 2);
    await app.scanAt(3 * MIN, hdfcSms('s1', MIN, NEW.last4, '600000000001'), hdfcSms('s2', 2 * MIN, NEW.last4, '600000000002', 'ravi@okicici'));
    await app.services.trackedAccounts.setState(NEW, 'ignored');
    expect(await statuses(app, ['n-1', 's1', 's2'])).toEqual(['n-1 ignored', 's1 ignored', 's2 ignored']);
    expect(await debits(app)).toEqual([]);
    expect(await reviewIds(app)).toEqual([]);
    expect(await app.services.trackedAccounts.undecided()).toEqual([]);
  });

  // SPEC.md section 12: a write that fails part way loses no signal. Answering again finishes the job.
  it.each<{ case: string; order: 'notification-first' | 'sms-first'; state: 'tracked' | 'ignored'; failOn: 'insert' | 'pair' | 'update'; expected: string[] }>([
    { case: 'Ignore, the second write fails', order: 'notification-first', state: 'ignored', failOn: 'update', expected: ['n-1 ignored', 's1 ignored'] },
    { case: 'Ignore, SMS first, the second write fails', order: 'sms-first', state: 'ignored', failOn: 'update', expected: ['n-1 ignored', 's1 ignored'] },
    { case: 'Track, SMS first, the notification write fails', order: 'sms-first', state: 'tracked', failOn: 'pair', expected: ['n-1 matched', 's1 assigned'] },
    { case: 'Track, notification first, the SMS write fails', order: 'notification-first', state: 'tracked', failOn: 'pair', expected: ['n-1 assigned', 's1 matched'] },
  ])('$case; answering again places or drops the rest', async ({ order, state, failOn, expected }) => {
    const app = await pickedInstall();
    const sms = hdfcSms('s1', MIN, NEW.last4, '600000000001');
    const note = { id: 'n-1', app: 'gpay', postedAt: '', amount: 20000, payeeUpiId: null, payeeName: 'Tea', upiRef: null } as const;
    if (order === 'notification-first') {
      app.notifications.simulate({ ...note, postedAt: at(0) }, null);
      await app.scanAt(MIN / 2);
      await app.scanAt(2 * MIN, sms);
    } else {
      await app.scanAt(2 * MIN, sms);
      app.notifications.simulate({ ...note, postedAt: at(2 * MIN) }, null);
      await app.scanAt(3 * MIN);
    }
    const signals = app.repos.paymentSignals;
    const real = signals[failOn].bind(signals) as (...args: unknown[]) => Promise<unknown>;
    const failAt = failOn === 'update' ? 2 : 1;
    let calls = 0;
    const write = jest.spyOn(signals, failOn).mockImplementation((async (...args: unknown[]) => {
      calls += 1;
      if (calls === failAt) throw new Error('disk full');
      return real(...args);
    }) as never);
    await expect(app.services.trackedAccounts.setState(NEW, state)).rejects.toThrow('disk full');
    write.mockRestore();
    await app.services.trackedAccounts.setState(NEW, state);
    expect(await statuses(app, ['n-1', 's1'])).toEqual(expected);
    expect(await app.repos.paymentSignals.listByStatus('held')).toEqual([]);
  });

  it('a later debit from that account is dropped', async () => {
    const app = await pickedInstall();
    await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    await app.services.trackedAccounts.setState(NEW, 'ignored');
    const next = await app.scanAt(3 * MIN, hdfcSms('s2', 2 * MIN, NEW.last4, '600000000002'));
    expect(next.dropped.map((s) => s.id)).toEqual(['s2']);
    expect(await debits(app)).toEqual([]);
  });
});

// Story 17, SPEC.md section 10: bapp asks with a phone notification, once per account, and asks for
// the notification permission the first time it needs it. Denied: the question waits in Settings.
describe('the new-account question on the phone', () => {
  it.each<{ case: string; permission: PermissionState; onRequest: PermissionState; expected: { requests: number; shown: string[] } }>([
    { case: 'permission granted: posted', permission: 'granted', onRequest: 'granted', expected: { requests: 0, shown: ['hdfc:5678'] } },
    { case: 'never asked, allowed at the prompt: posted', permission: 'undetermined', onRequest: 'granted', expected: { requests: 1, shown: ['hdfc:5678'] } },
    { case: 'never asked, denied at the prompt: not posted', permission: 'undetermined', onRequest: 'denied', expected: { requests: 1, shown: [] } },
    { case: 'denied before: not asked again, not posted', permission: 'denied', onRequest: 'granted', expected: { requests: 0, shown: [] } },
    { case: 'web: nothing to post', permission: 'unavailable', onRequest: 'granted', expected: { requests: 0, shown: [] } },
  ])('$case; the question waits in Settings either way', async ({ permission, onRequest, expected }) => {
    const app = await pickedInstall(permission, onRequest);
    await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    expect(app.phone.requests).toBe(expected.requests);
    expect([...app.phone.shown.keys()]).toEqual(expected.shown);
    expect((await app.services.trackedAccounts.undecided()).map((a) => a.label)).toEqual(['HDFC Bank XX5678']);
  });

  it('reads "New account found: HDFC Bank XX5678" and "Track its debits?"', async () => {
    const app = await pickedInstall();
    await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    expect(app.phone.shown.get('hdfc:5678')).toEqual({ title: 'New account found: HDFC Bank XX5678', body: 'Track its debits?' });
    expect(accountQuestionText(NEW)).toEqual({ title: 'New account found: HDFC Bank XX5678', body: 'Track its debits?' });
  });

  it.each<{ case: string; scans: InboxSms[][]; expected: string[] }>([
    { case: 'a second debit from the same account: asked once', scans: [[hdfcSms('s1', 0, NEW.last4, '600000000001')], [hdfcSms('s2', 2 * MIN, NEW.last4, '600000000002')]], expected: ['hdfc:5678'] },
    { case: 'two new accounts: one question each', scans: [[hdfcSms('s1', 0, NEW.last4, '600000000001'), hdfcSms('s2', MIN, '9999', '600000000002')]], expected: ['hdfc:5678', 'hdfc:9999'] },
    { case: 'a tracked account: nothing to ask', scans: [[hdfcSms('s1', 0, MINE.last4, '600000000001')]], expected: [] },
    { case: 'nothing read: nothing to ask', scans: [[]], expected: [] },
  ])('$case', async ({ scans, expected }) => {
    const app = await pickedInstall();
    for (const [i, messages] of scans.entries()) await app.scanAt((i + 1) * 3 * MIN, ...messages);
    expect(app.phone.posted).toEqual(expected);
  });

  // The ask runs after the scan, outside the scan queue: Android's prompt holds up neither a scan nor an answer.
  it.each<{ case: string; during: (app: Install) => Promise<unknown>; expected: { requests: number; posted: string[]; shown: string[]; state: string } }>([
    {
      case: 'a second scan while the prompt is open: one prompt, one post',
      during: (app) => app.scanAt(3 * MIN, hdfcSms('s2', 2 * MIN, NEW.last4, '600000000002')),
      expected: { requests: 1, posted: ['hdfc:5678'], shown: ['hdfc:5678'], state: 'undecided' },
    },
    {
      case: 'answered in Settings while the prompt is open: no question left on the phone',
      during: (app) => app.services.trackedAccounts.setState(NEW, 'ignored'),
      expected: { requests: 1, posted: ['hdfc:5678'], shown: [], state: 'ignored' },
    },
  ])('$case', async ({ during, expected }) => {
    const app = await pickedInstall('undetermined', 'granted');
    const prompt = app.phone.requestPermission.bind(app.phone);
    let open!: () => void;
    let release!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    jest.spyOn(app.phone, 'requestPermission').mockImplementationOnce(async () => {
      open();
      await released;
      return prompt();
    });
    const first = app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    await opened;
    const second = during(app);
    await flush();
    release();
    await Promise.all([first, second]);
    expect(app.phone.requests).toBe(expected.requests);
    expect(app.phone.posted).toEqual(expected.posted);
    expect([...app.phone.shown.keys()]).toEqual(expected.shown);
    expect((await app.repos.trackedAccounts.list()).find((a) => a.last4 === NEW.last4)?.state).toBe(expected.state);
  });

  it('a notification that fails to post loses no signal, and is tried again after the next scan', async () => {
    const app = await pickedInstall();
    jest.spyOn(app.phone, 'postAccountQuestion').mockRejectedValueOnce(new Error('channel blocked'));
    await expect(app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'))).rejects.toThrow('channel blocked');
    expect(await statuses(app, ['s1'])).toEqual(['s1 held']);
    await app.scanAt(3 * MIN);
    expect(app.phone.posted).toEqual(['hdfc:5678']);
  });

  it('before the first pick every account counts: nothing to ask', async () => {
    const app = await pickedInstall();
    await app.repos.settings.set('trackedAccountsPicked', false, at(0));
    await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    expect(app.phone.posted).toEqual([]);
  });

  it('Reset app forgets which accounts were asked about', async () => {
    const app = await pickedInstall();
    await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    await app.services.data.reset();
    expect(await app.services.settings.get('accountsAsked')).toEqual([]);
  });
});

// Stories 17 and 21: Track or Ignore on the notification, or in Settings, answers once.
describe('TrackedAccountsService.listenForAnswers', () => {
  it.each<{ case: string; state: 'tracked' | 'ignored'; expected: string }>([
    { case: 'Track on the notification places the held debit', state: 'tracked', expected: 's1 assigned' },
    { case: 'Ignore on the notification drops it', state: 'ignored', expected: 's1 ignored' },
  ])('$case and removes the notification', async ({ state, expected }) => {
    const app = await pickedInstall();
    const errors: Error[] = [];
    const stop = app.services.trackedAccounts.listenForAnswers((e) => errors.push(e));
    await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    const answered = new Promise<void>((resolve) => app.services.events.subscribe((e) => e.type === 'accounts-changed' && resolve()));
    app.phone.tap({ ...NEW, state });
    await answered;
    await flush();
    expect(await statuses(app, ['s1'])).toEqual([expected]);
    expect([...app.phone.shown.keys()]).toEqual([]);
    expect(errors).toEqual([]);
    stop();
  });

  it('a failed answer is reported, and the question stays', async () => {
    const app = await pickedInstall();
    await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    jest.spyOn(app.repos.trackedAccounts, 'setStates').mockRejectedValueOnce(new Error('disk full'));
    const errors: Error[] = [];
    const reported = new Promise<void>((resolve) => app.services.trackedAccounts.listenForAnswers((e) => { errors.push(e); resolve(); }));
    app.phone.tap({ ...NEW, state: 'tracked' });
    await reported;
    expect(errors.map((e) => e.message)).toEqual(['disk full']);
    expect((await app.services.trackedAccounts.undecided()).map((a) => a.label)).toEqual(['HDFC Bank XX5678']);
    expect([...app.phone.shown.keys()]).toEqual(['hdfc:5678']);
  });

  it('answering in Settings removes the notification too', async () => {
    const app = await pickedInstall();
    await app.scanAt(MIN, hdfcSms('s1', 0, NEW.last4, '600000000001'));
    await app.services.trackedAccounts.setState(NEW, 'ignored');
    expect([...app.phone.shown.keys()]).toEqual([]);
  });
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A bapp QR payment of ₹200 to tea@okaxis from Food, started 1 minute before the SMS. */
function bappPayment(status: 'pending' | 'confirmed', verification: 'auto' | null): Entry {
  return entry('pay', {
    walletId: 'food', status, verification, source: 'qr', amount: 20000, occurredAt: at(-MIN), periodKey: '2026-12',
    merchantUpiId: 'tea@okaxis', merchantName: 'Tea', resolvedAt: status === 'confirmed' ? at(29 * MIN) : null,
  });
}

/** A wallet card choice for the ₹200 SMS. */
function choice(walletId: string): CardChoice {
  return { id: 'c1', amount: 20000, upiRef: '600000000001', payeeUpiId: 'ravi@okicici', receivedAt: at(0), walletId, by: 'user', decidedAt: at(0) };
}
