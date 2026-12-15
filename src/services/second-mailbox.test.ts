// Runs with TZ=Asia/Kolkata (jest setup).
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { TrackedAccountState } from '@/types/accounts';
import type { Entry, Wallet } from '@/types/ledger';
import type { Mailbox, MailMessage, MailQuery } from '@/types/mail';
import type { InboxSms } from '@/types/payments';
import type { Settings } from '@/types/settings';

import { movableClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { MailboxAlreadyConnectedError, MailboxLimitError } from './mail-sync';

const CONNECTED = '2026-12-01T00:00:00.000Z';
const T0 = Date.parse('2026-12-14T05:00:00.000Z');
const SEC = 1000;
const MIN = 60 * SEC;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const R1 = '634812345678';
const R2 = '634812345679';
const mailbox = (id: string, over: Partial<Mailbox> = {}): Mailbox => ({ id, address: `${id}@gmail.com`, state: 'connected', connectedAt: CONNECTED, ...over });
const TWO = [mailbox('mb1'), mailbox('mb2')];

const wallet = (id: string, over: Partial<Wallet> = {}): Wallet => ({
  id, name: id, icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 100000, unusedMoney: 'expire',
  period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null, ...over,
});
const WALLETS = [wallet('food', { name: 'Food', categoryTag: 'food' }), wallet('other', { name: 'Other', isSystem: true, monthlyAmount: 0, sortOrder: 9 })];

/**
 * An HDFC UPI debit alert, sent `ms` after T0: ₹200 to Swiggy (Food by brand) from account 4321,
 * with reference `ref`, or none when `ref` is null.
 */
function alert(id: string, ms: number, over: { ref?: string | null; rupees?: string; account?: string; vpa?: string } = {}): MailMessage {
  const { ref = R1, rupees = '200.00', account = '4321', vpa = 'swiggy@icici' } = over;
  const tail = ref === null ? '' : ` Your UPI transaction reference number is ${ref}.`;
  return {
    id, from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: '❗  You have done a UPI txn. Check details!',
    body: `Dear Customer,\n\nRs.${rupees} has been debited from account ${account} to VPA ${vpa} SWIGGY on 14-12-26.${tail}\n\nWarm Regards,\nHDFC Bank`,
    sentAt: at(ms), receivedAt: at(ms),
  };
}

const hdfcSms = (id: string, ms: number): InboxSms => ({
  id, sender: 'AX-HDFCBK', receivedAt: at(ms), body: `Rs.200.00 debited from a/c **4321 on 14-12-26 to VPA swiggy@icici(UPI Ref No ${R1}). Not you? Call 18002586161`,
});

const pending = (id: string): Entry => ({
  id, walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12', occurredAt: at(0), resolvedAt: null,
  source: 'qr', verification: null, merchantUpiId: 'swiggy@icici', merchantName: 'Swiggy', merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false,
});

async function setup(over: { mailboxes?: Mailbox[]; entries?: Entry[]; settings?: Partial<Settings>; mail?: MemoryMailRepository } = {}) {
  const clock = movableClock(at(0));
  const mail = over.mail ?? new MemoryMailRepository(over.mailboxes ?? TWO, () => clock.now());
  const smsInbox = new MemorySmsInboxRepository('granted');
  const repos = { ...memoryRepositories(), mail, smsInbox, paymentNotifications: new MemoryPaymentNotificationsRepository('granted') };
  const services = createServices(repos, { clock, ids: sequentialIds() });
  const settings: Partial<Settings> = { onboardedAt: CONNECTED, smsEnabled: true, ...over.settings };
  for (const [key, value] of Object.entries(settings)) await repos.settings.set(key as keyof Settings, value as never, at(0));
  for (const w of WALLETS) await repos.wallets.insert(w, at(0));
  for (const e of over.entries ?? []) await repos.entries.insert(e, at(0));
  return { clock, mail, smsInbox, repos, services };
}

const debits = async (repos: Awaited<ReturnType<typeof setup>>['repos']) =>
  (await repos.entries.list({ direction: 'out', limit: 50 })).items.filter((e) => e.kind === 'debit').map((e) => ({ amount: e.amount, source: e.source, status: e.status, verification: e.verification }));

/** One step: deliver to each mailbox at `ms`, then tap Refresh. */
type Step = { ms: number; mb1?: MailMessage[]; mb2?: MailMessage[]; sms?: InboxSms[] };
type Debit = { amount: number; source: string; status: string; verification: string | null };
const outside = (amount = 20000): Debit => ({ amount, source: 'email', status: 'confirmed', verification: 'email' });

// .scratch/bank-email/spec.md, signal identity and mail sync step 6, story 45: the same alert in
// both connected mailboxes is one signal, so one payment makes one entry. Story 46: two real
// payments stay two.
describe('MailSyncService.refresh: two mailboxes, one entry per payment', () => {
  it.each<{ case: string; entries?: Entry[]; steps: Step[]; expected: { debits: Debit[]; signals: Record<string, string> } }>([
    {
      case: 'the alert in both mailboxes: one entry, the second copy is not saved',
      steps: [{ ms: 3 * MIN, mb1: [alert('a', MIN)], mb2: [alert('b', MIN)] }],
      expected: { debits: [outside()], signals: { 'e-mb1-a': 'assigned', 'e-mb2-b': 'none' } },
    },
    {
      case: 'only in the second mailbox: it counts',
      steps: [{ ms: 3 * MIN, mb2: [alert('b', MIN)] }],
      expected: { debits: [outside()], signals: { 'e-mb2-b': 'assigned' } },
    },
    {
      case: 'the copy reaches the second mailbox one Refresh later: still one entry',
      steps: [{ ms: 3 * MIN, mb1: [alert('a', MIN)] }, { ms: 20 * MIN, mb2: [alert('b', MIN)] }],
      expected: { debits: [outside()], signals: { 'e-mb1-a': 'assigned', 'e-mb2-b': 'none' } },
    },
    {
      case: 'without a reference, in both mailboxes: one entry',
      steps: [{ ms: 3 * MIN, mb1: [alert('a', MIN, { ref: null })], mb2: [alert('b', MIN, { ref: null })] }],
      expected: { debits: [outside()], signals: { 'e-mb1-a': 'assigned', 'e-mb2-b': 'none' } },
    },
    {
      case: 'DBS-style second email without the reference, in one mailbox: one entry',
      steps: [{ ms: 3 * MIN, mb1: [alert('a', MIN), alert('a2', MIN + 30 * SEC, { ref: null })] }],
      expected: { debits: [outside()], signals: { 'e-mb1-a': 'assigned', 'e-mb1-a2': 'none' } },
    },
    {
      case: 'two real ₹200 payments a minute apart, both in both mailboxes: two entries',
      steps: [{ ms: 5 * MIN, mb1: [alert('a', MIN), alert('c', 2 * MIN, { ref: R2 })], mb2: [alert('b', MIN), alert('d', 2 * MIN, { ref: R2 })] }],
      expected: { debits: [outside(), outside()], signals: { 'e-mb1-a': 'assigned', 'e-mb1-c': 'assigned', 'e-mb2-b': 'none', 'e-mb2-d': 'none' } },
    },
    {
      case: 'two real payments a minute apart without references, in both mailboxes: two entries',
      steps: [{ ms: 5 * MIN, mb1: [alert('a', MIN, { ref: null }), alert('c', 2 * MIN, { ref: null })], mb2: [alert('b', MIN, { ref: null }), alert('d', 2 * MIN, { ref: null })] }],
      expected: { debits: [outside(), outside()], signals: { 'e-mb1-a': 'assigned', 'e-mb1-c': 'assigned', 'e-mb2-b': 'none', 'e-mb2-d': 'none' } },
    },
    {
      case: 'two payments without references, the second mailbox gets both first, Refresh again: still two entries',
      steps: [
        { ms: 3 * MIN, mb1: [alert('a', MIN, { ref: null })], mb2: [alert('b', MIN, { ref: null }), alert('d', MIN + 90 * SEC, { ref: null })] },
        { ms: 3 * MIN + 30 * SEC },
        { ms: 4 * MIN, mb1: [alert('c', MIN + 90 * SEC, { ref: null })] },
      ],
      expected: { debits: [outside(), outside()], signals: { 'e-mb1-a': 'assigned', 'e-mb2-d': 'assigned', 'e-mb2-b': 'none', 'e-mb1-c': 'none' } },
    },
    {
      case: 'a late copy and a second payment read together: the second raises the bapp payment marked paid a minute later',
      entries: [{ ...pending('paid'), status: 'confirmed', verification: 'manual', occurredAt: at(2 * MIN + 30 * SEC), resolvedAt: at(2 * MIN + 30 * SEC) }],
      steps: [{ ms: 3 * MIN, mb1: [alert('a', MIN, { ref: null })] }, { ms: 8 * MIN }, { ms: 10 * MIN, mb1: [alert('c', 2 * MIN, { ref: null })], mb2: [alert('b', MIN, { ref: null })] }],
      expected: { debits: [{ amount: 20000, source: 'qr', status: 'confirmed', verification: 'email' }, outside()], signals: { 'e-mb1-a': 'assigned', 'e-mb1-c': 'matched', 'e-mb2-b': 'none' } },
    },
    {
      case: 'a payment started in bapp, the alert in both mailboxes: confirmed once, verification email',
      entries: [pending('pay')],
      steps: [{ ms: 3 * MIN, mb1: [alert('a', MIN)], mb2: [alert('b', MIN)] }],
      expected: { debits: [{ amount: 20000, source: 'qr', status: 'confirmed', verification: 'email' }], signals: { 'e-mb1-a': 'matched', 'e-mb2-b': 'none' } },
    },
    {
      case: 'the SMS, then the alert in both mailboxes: one entry, the SMS pairs with one email',
      steps: [{ ms: MIN, sms: [hdfcSms('s1', 30 * SEC)] }, { ms: 3 * MIN, mb1: [alert('a', MIN)], mb2: [alert('b', MIN)] }],
      expected: { debits: [{ amount: 20000, source: 'sms', status: 'confirmed', verification: 'sms' }], signals: { s1: 'assigned', 'e-mb1-a': 'matched', 'e-mb2-b': 'none' } },
    },
  ])('$case', async ({ entries, steps, expected }) => {
    const { clock, mail, smsInbox, repos, services } = await setup({ entries });
    for (const step of steps) {
      clock.set(at(step.ms));
      for (const m of step.mb1 ?? []) mail.deliver('mb1', m);
      for (const m of step.mb2 ?? []) mail.deliver('mb2', m);
      for (const m of step.sms ?? []) smsInbox.simulate(m);
      await services.mailSync.refresh();
    }
    await expect(debits(repos)).resolves.toEqual(expected.debits);
    const signals: Record<string, string> = {};
    for (const id of Object.keys(expected.signals)) signals[id] = (await repos.paymentSignals.get(id))?.status ?? 'none';
    expect(signals).toEqual(expected.signals);
  });
});

// SPEC.md section 5, connected mailboxes: up to two mailboxes. "Add Gmail account" shows while
// fewer than two are listed; a disconnected one still counts, a removed one does not.
describe('MailSyncService.connect: up to two mailboxes', () => {
  it.each<{ case: string; mailboxes: Mailbox[]; expected: string | typeof MailboxLimitError; listed: Record<string, string> }>([
    { case: 'none: the first connects', mailboxes: [], expected: 'mb1', listed: { mb1: 'connected' } },
    { case: 'one connected: the second connects', mailboxes: [mailbox('mb1')], expected: 'mb2', listed: { mb1: 'connected', mb2: 'connected' } },
    { case: 'one disconnected: the second connects', mailboxes: [mailbox('mb1', { state: 'needs-reconnect' })], expected: 'mb2', listed: { mb1: 'needs-reconnect', mb2: 'connected' } },
    { case: 'two connected: a third is refused before any consent screen', mailboxes: TWO, expected: MailboxLimitError, listed: { mb1: 'connected', mb2: 'connected' } },
    { case: 'one connected and one disconnected: refused, Reconnect is the way back', mailboxes: [mailbox('mb1'), mailbox('mb2', { state: 'needs-reconnect' })], expected: MailboxLimitError, listed: { mb1: 'connected', mb2: 'needs-reconnect' } },
    { case: 'two listed, one removed: another connects', mailboxes: [mailbox('mb1'), mailbox('mb2', { state: 'removed' })], expected: 'mb3', listed: { mb1: 'connected', mb2: 'removed', mb3: 'connected' } },
  ])('$case', async ({ mailboxes, expected, listed }) => {
    const { mail, services } = await setup({ mailboxes });
    const connects = jest.spyOn(mail, 'connect');
    if (typeof expected === 'function') {
      await expect(services.mailSync.connect()).rejects.toBeInstanceOf(expected);
      expect(connects).not.toHaveBeenCalled();
    } else {
      await expect(services.mailSync.connect()).resolves.toMatchObject({ id: expected, state: 'connected' });
    }
    expect(Object.fromEntries((await mail.listMailboxes()).map((m) => [m.id, m.state]))).toEqual(listed);
  });

  it('the limit error names the limit', () => {
    expect(new MailboxLimitError().message).toBe('You can connect up to 2 Gmail accounts. Remove one to add another.');
  });

  it('picking the account that is already connected: refused, the mailbox stays as it was and nothing is fetched', async () => {
    const mail = new (class extends MemoryMailRepository {
      override async connect(): Promise<Mailbox> {
        return mailbox('mb1');
      }
    })([mailbox('mb1')]);
    const { services } = await setup({ mail });
    await expect(services.mailSync.connect()).rejects.toEqual(new MailboxAlreadyConnectedError('mb1@gmail.com'));
    expect(new MailboxAlreadyConnectedError('mb1@gmail.com').message).toBe('mb1@gmail.com is already connected. Pick another account.');
    expect(services.mailSync.nextDue()).toBeNull();
  });

  it('picking the account that is disconnected: it is reconnected and a fetch is due', async () => {
    const mail = new (class extends MemoryMailRepository {
      override async connect(): Promise<Mailbox> {
        return mailbox('mb1');
      }
    })([mailbox('mb1', { state: 'needs-reconnect' })]);
    const { clock, services } = await setup({ mail });
    await expect(services.mailSync.connect()).resolves.toMatchObject({ id: 'mb1', state: 'connected' });
    expect(services.mailSync.nextDue()).toBe(clock.now());
  });
});

// Spec, connecting mailboxes stories 16 and 22, and mail sync first sync: an account found in both
// mailboxes is listed and tracked once. Adding a second mailbox after the pick asks only about the
// accounts it brings that were not seen before.
describe('MailSyncService: tracked accounts with a second mailbox', () => {
  const states = async (repos: Awaited<ReturnType<typeof setup>>['repos']) =>
    Object.fromEntries((await repos.trackedAccounts.list()).map((a) => [`${a.bankId}:${a.last4}`, a.state]));

  it.each<{ case: string; mb1: MailMessage[]; mb2: MailMessage[]; pickFirst: boolean; expected: { accounts: Record<string, TrackedAccountState>; undecided: string[]; pickNeeded: boolean } }>([
    {
      case: 'before the pick, the same account in both: listed once for the pick',
      mb1: [alert('a', -2 * 24 * 60 * MIN)], mb2: [alert('b', -2 * 24 * 60 * MIN)], pickFirst: false,
      expected: { accounts: { 'hdfc:4321': 'undecided' }, undecided: [], pickNeeded: true },
    },
    {
      case: 'after the pick, the second mailbox finds the tracked account again: it stays tracked, nothing is asked',
      mb1: [alert('a', -2 * 24 * 60 * MIN)], mb2: [alert('b', -2 * 24 * 60 * MIN)], pickFirst: true,
      expected: { accounts: { 'hdfc:4321': 'tracked' }, undecided: [], pickNeeded: false },
    },
    {
      case: 'after the pick, the second mailbox brings a new account: only it is asked about',
      mb1: [alert('a', -2 * 24 * 60 * MIN)], mb2: [alert('b', -2 * 24 * 60 * MIN), alert('c', -24 * 60 * MIN, { account: '5678', ref: R2 })], pickFirst: true,
      expected: { accounts: { 'hdfc:4321': 'tracked', 'hdfc:5678': 'undecided' }, undecided: ['HDFC Bank XX5678'], pickNeeded: false },
    },
  ])('$case', async ({ mb1, mb2, pickFirst, expected }) => {
    const { clock, mail, repos, services } = await setup({ mailboxes: [mailbox('mb1')] });
    for (const m of mb1) mail.deliver('mb1', m);
    await services.mailSync.refresh();
    if (pickFirst) await services.trackedAccounts.pick([{ bankId: 'hdfc', last4: '4321' }]);
    clock.set(at(5 * MIN));
    const second = await services.mailSync.connect();
    for (const m of mb2) mail.deliver(second!.id, m);
    await services.mailSync.due();
    await expect(states(repos)).resolves.toEqual(expected.accounts);
    expect((await services.trackedAccounts.undecided()).map((a) => a.label)).toEqual(expected.undecided);
    await expect(services.trackedAccounts.pickNeeded()).resolves.toBe(expected.pickNeeded);
  });
});

// Spec story 8: removing one of two mailboxes keeps its entries and the tracked accounts, and the
// other mailbox keeps being fetched.
describe('MailSyncService.remove: one of two mailboxes', () => {
  it('entries and tracked accounts stay; only the other mailbox is searched', async () => {
    const { clock, mail, repos, services } = await setup();
    mail.deliver('mb2', alert('b', MIN));
    clock.set(at(3 * MIN));
    await services.mailSync.refresh();
    await services.trackedAccounts.pick([{ bankId: 'hdfc', last4: '4321' }]);
    await services.mailSync.remove('mb2');
    clock.set(at(30 * MIN));
    mail.calls.length = 0;
    await services.mailSync.refresh();
    await expect(debits(repos)).resolves.toEqual([outside()]);
    expect((await repos.trackedAccounts.list()).map((a) => [a.bankId, a.last4, a.state])).toEqual([['hdfc', '4321', 'tracked']]);
    expect(mail.calls.filter((c) => c.kind === 'search').map((c) => c.mailboxId)).toEqual(['mb1']);
    expect((await services.mailSync.status()).mailboxes.map((m) => m.id)).toEqual(['mb1']);
  });
});

/** The first mailbox's search fails with `error`; the second works. */
class FirstMailboxFails extends MemoryMailRepository {
  constructor(
    mailboxes: Mailbox[],
    private readonly error: Error,
  ) {
    super(mailboxes);
  }

  override async search(mailboxId: string, query: MailQuery) {
    if (mailboxId === 'mb1') throw this.error;
    return super.search(mailboxId, query);
  }
}

// Spec, mailboxes: each mailbox has its own consent, search window, back-off and disconnected
// state (ticket 08 follow-up 2): a failure in one mailbox never stops the other.
describe('MailSyncService: one mailbox fails, the other still fetches', () => {
  it('a Gmail error in the first mailbox: the second is still fetched and scanned, then Refresh fails with the error', async () => {
    const mail = new FirstMailboxFails(TWO, new Error("Gmail didn't answer (error 500). Try again later."));
    const { clock, repos, services } = await setup({ mail });
    mail.deliver('mb2', alert('b', MIN));
    clock.set(at(3 * MIN));
    await expect(services.mailSync.refresh()).rejects.toThrow("Gmail didn't answer (error 500). Try again later.");
    await expect(debits(repos)).resolves.toEqual([outside()]);
    const state = await repos.settings.get('mailFetch');
    expect(state?.mailboxes.mb1?.lastSuccessAt ?? null).toBeNull();
    expect(state?.mailboxes.mb2?.lastSuccessAt).toBe(at(3 * MIN));
  });

  it('a Gmail error in the first mailbox during a follow-up: the second is still scanned, then due() fails', async () => {
    const mail = new FirstMailboxFails(TWO, new Error('Network request failed'));
    const { clock, repos, services } = await setup({ mail, entries: [pending('pay')] });
    mail.deliver('mb2', alert('b', MIN));
    clock.set(at(3 * MIN));
    await expect(services.mailSync.opened()).rejects.toThrow('Network request failed');
    await expect(debits(repos)).resolves.toEqual([{ amount: 20000, source: 'qr', status: 'confirmed', verification: 'email' }]);
  });

  it('a rate limit in the first mailbox: it backs off alone, the second is fetched', async () => {
    const { clock, mail, repos, services } = await setup();
    mail.deliver('mb2', alert('b', MIN));
    mail.rateLimit(1);
    clock.set(at(3 * MIN));
    const result = await services.mailSync.refresh();
    expect(result.fetch.skipped).toEqual({ mb1: 'backoff' });
    await expect(debits(repos)).resolves.toEqual([outside()]);
    const state = await repos.settings.get('mailFetch');
    expect(state?.mailboxes.mb1?.backoff).not.toBeNull();
    expect(state?.mailboxes.mb2?.backoff ?? null).toBeNull();
  });
});
