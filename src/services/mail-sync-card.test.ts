// Ticket 16, the wallet card from bank email (.scratch/bank-email/spec.md, mail sync step 9;
// SPEC.md section 5, payments made outside bapp, rules 4 to 6). A fetch asks the card to open for
// every fresh outside payment it found, in one request, oldest first (design pass 1: a bank email
// waits a day for its card). The memory card records each request; the native card then applies the
// same rules again from its published state (card-rules.json, cardDecision), plus the duplicate
// rule. A stale debit never asks: the next scan places it by brand or sends it to To review.
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryWalletCardRepository } from '@/repositories/wallet-card/memory';
import { memoryRepositories } from '@/testing/services';
import type { TrackedAccountState } from '@/types/accounts';
import type { Entry, Wallet } from '@/types/ledger';
import type { Mailbox, MailMessage } from '@/types/mail';
import type { CardRequest } from '@/types/payments';

import { movableClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';
import type { FetchFrom } from './mail-sync';

const CONNECTED = '2026-12-01T00:00:00.000Z';
const T0 = Date.parse('2026-12-14T05:00:00.000Z'); // 10:30 in India
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const REF = '634812345678';
const mailbox = (id: string): Mailbox => ({ id, address: `${id}@example.com`, state: 'connected', connectedAt: CONNECTED });

const WALLETS: Wallet[] = [
  { id: 'food', name: 'Food', icon: '*', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 100000, unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null },
  { id: 'chai', name: 'Chai', icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 100000, unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 1, archivedAt: null },
  { id: 'other', name: 'Other', icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 0, unusedMoney: 'expire', period: 'monthly', isSystem: true, sortOrder: 9, archivedAt: null },
];

type Email = { id: string; ms: number; ref?: string | null; account?: string; vpa?: string; name?: string; rupees?: string };

/** An HDFC UPI debit alert. It prints only the date, so its signal time is the sent time, `ms` after T0. */
function hdfcEmail({ id, ms, ref = REF, account = '4321', vpa = 'sharmatea@ybl', name = 'SHARMA TEA STALL', rupees = '200.00' }: Email): MailMessage {
  const refLine = ref === null ? '' : ` Your UPI transaction reference number is ${ref}.`;
  return {
    id, from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: '❗  You have done a UPI txn. Check details!',
    body: `Dear Customer,\n\nRs.${rupees} has been debited from account ${account} to VPA ${vpa} ${name} on 14-12-26.${refLine}\n\nWarm Regards,\nHDFC Bank`,
    sentAt: at(ms), receivedAt: at(ms),
  };
}

const pendingPayment = (startedMs: number, amount = 20000): Entry => ({
  id: 'pay', walletId: 'food', kind: 'debit', status: 'pending', amount, periodKey: '2026-12', occurredAt: at(startedMs), resolvedAt: null,
  source: 'qr', verification: null, merchantUpiId: 'sharmatea@ybl', merchantName: 'Sharma Tea Stall', merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false,
});

type Setup = {
  mailboxes?: string[];
  emails: (Email & { mailbox?: string })[];
  entries?: Entry[];
  /** After the first pick, with these accounts. Absent: no pick yet, every account counts. */
  accounts?: { last4: string; state: TrackedAccountState }[];
};

async function setup(s: Setup) {
  const clock = movableClock(at(0));
  const mail = new MemoryMailRepository((s.mailboxes ?? ['mb1']).map(mailbox));
  const walletCard = new MemoryWalletCardRepository('ready');
  const repos = { ...memoryRepositories(), mail, walletCard };
  await repos.settings.set('onboardedAt', CONNECTED, at(0));
  for (const w of WALLETS) await repos.wallets.insert(w, at(0));
  for (const e of s.entries ?? []) await repos.entries.insert(e, at(0));
  if (s.accounts) {
    await repos.trackedAccounts.noteSeen(s.accounts.map((a) => ({ bankId: 'hdfc', last4: a.last4 })), at(0));
    await repos.trackedAccounts.setStates(s.accounts.map((a) => ({ bankId: 'hdfc', last4: a.last4, state: a.state })), at(0));
    await repos.settings.set('trackedAccountsPicked', true, at(0));
  }
  for (const e of s.emails) mail.deliver(e.mailbox ?? 'mb1', hdfcEmail(e));
  const services = createServices(repos, { clock, ids: sequentialIds() });
  return { clock, repos, services, walletCard };
}

const id = (messageId: string, mailboxId = 'mb1') => `e-${mailboxId}-${messageId}`;

// Mail sync step 9: fresh (signal time within 24 hours), no bapp payment pending near it, account
// tracked, the same alert asked once. Background fetches (ticket 15) and foreground ones alike: the
// native card stays shut while bapp is in front, but records the payment so its SMS opens no card.
describe('MailSyncService.fetch: which bank emails ask the wallet card to open', () => {
  it.each<Setup & { case: string; fetchMs: number; from?: FetchFrom; expected: string[] }>([
    { case: 'one debit 3 minutes old, background: asks once', emails: [{ id: 'm1', ms: 0 }], fetchMs: 3 * MIN, expected: [id('m1')] },
    { case: '9 minutes old: asks', emails: [{ id: 'm1', ms: 0 }], fetchMs: 9 * MIN, expected: [id('m1')] },
    { case: '11 minutes old: asks (a bank email waits a day, not 10 minutes)', emails: [{ id: 'm1', ms: 0 }], fetchMs: 11 * MIN, expected: [id('m1')] },
    { case: '23 hours old: asks', emails: [{ id: 'm1', ms: 0 }], fetchMs: 23 * HOUR, expected: [id('m1')] },
    { case: 'exactly 24 hours old: asks', emails: [{ id: 'm1', ms: 0 }], fetchMs: 24 * HOUR, expected: [id('m1')] },
    { case: '24 hours and 1 second old: stale, does not ask', emails: [{ id: 'm1', ms: 0 }], fetchMs: 24 * HOUR + SEC, expected: [] },
    { case: '25 hours old: stale, does not ask', emails: [{ id: 'm1', ms: 0 }], fetchMs: 25 * HOUR, expected: [] },
    {
      case: 'three stale debits in one fetch: no card at all',
      emails: [{ id: 'm1', ms: 0, ref: '634800000001' }, { id: 'm2', ms: 5 * MIN, ref: '634800000002' }, { id: 'm3', ms: 9 * MIN, ref: '634800000003' }],
      fetchMs: 25 * HOUR,
      expected: [],
    },
    {
      case: 'a stale and a fresh debit: asks for the fresh one only',
      emails: [{ id: 'm1', ms: 0, ref: '634800000001' }, { id: 'm2', ms: 2 * HOUR, ref: '634800000002' }],
      fetchMs: 25 * HOUR,
      expected: [id('m2')],
    },
    { case: 'a bapp payment started 1 minute before: no card, the scan confirms it (rule 4)', emails: [{ id: 'm1', ms: 0 }], entries: [pendingPayment(-MIN)], fetchMs: 2 * MIN, expected: [] },
    { case: 'a bapp payment of another amount started 40 minutes before: asks', emails: [{ id: 'm1', ms: 0 }], entries: [pendingPayment(-40 * MIN, 30000)], fetchMs: 2 * MIN, expected: [id('m1')] },
    { case: 'a bapp payment of the same amount started 40 minutes before: no card (rule 4, a bank email can be sent late)', emails: [{ id: 'm1', ms: 0 }], entries: [pendingPayment(-40 * MIN)], fetchMs: 2 * MIN, expected: [] },
    { case: 'a bapp payment of the same amount started 2 hours and 1 s before: asks', emails: [{ id: 'm1', ms: 0 }], entries: [pendingPayment(-2 * HOUR - 1000)], fetchMs: 2 * MIN, expected: [id('m1')] },
    { case: 'a tracked account: asks', emails: [{ id: 'm1', ms: 0 }], accounts: [{ last4: '4321', state: 'tracked' }], fetchMs: 2 * MIN, expected: [id('m1')] },
    { case: 'an ignored account: no card (rule 6)', emails: [{ id: 'm1', ms: 0 }], accounts: [{ last4: '4321', state: 'ignored' }], fetchMs: 2 * MIN, expected: [] },
    { case: 'an account not seen before the pick: held, no card', emails: [{ id: 'm1', ms: 0, account: '5555' }], accounts: [{ last4: '4321', state: 'tracked' }], fetchMs: 2 * MIN, expected: [] },
    { case: 'before the first pick every account counts: asks', emails: [{ id: 'm1', ms: 0, account: '5555' }], fetchMs: 2 * MIN, expected: [id('m1')] },
    {
      case: 'the same alert in both mailboxes: asks once',
      mailboxes: ['mb1', 'mb2'], emails: [{ id: 'm1', ms: 0 }, { id: 'x1', ms: 0, mailbox: 'mb2' }],
      fetchMs: 2 * MIN, expected: [id('m1')],
    },
    {
      case: 'two ₹20 teas a minute apart with no reference: two payments, asks twice',
      emails: [{ id: 'm1', ms: 0, ref: null, rupees: '20.00' }, { id: 'm2', ms: MIN, ref: null, rupees: '20.00' }],
      fetchMs: 2 * MIN, expected: [id('m1'), id('m2')],
    },
    { case: 'a foreground fetch asks too: the card records the payment', emails: [{ id: 'm1', ms: 0 }], fetchMs: 2 * MIN, from: 'foreground', expected: [id('m1')] },
  ])('$case', async ({ fetchMs, from = 'background', expected, ...s }) => {
    const { clock, services, walletCard } = await setup(s);
    clock.set(at(fetchMs));
    await services.mailSync.fetch('schedule', at(fetchMs), from);
    expect(walletCard.shown.map((r) => r.signalId)).toEqual(expected);
  });

  // SPEC.md section 5, beta banks: the card preselects a brand's wallet and adds it even when closed,
  // so a beta bank's email never opens one. The scan sends it to To review.
  it('a beta bank email asks for no card and lands in To review; an HDFC one in the same fetch asks', async () => {
    const { clock, repos, services, walletCard } = await setup({ emails: [{ id: 'm1', ms: 0 }] });
    repos.mail.deliver('mb1', {
      id: 'c1', from: 'Canara Bank <canaraalerts@canarabank.bank.in>', subject: 'Transaction alert', sentAt: at(MIN), receivedAt: at(MIN),
      body: 'INR 90.00 has been debited from your account XX8765 on 14/12/2026 for UPI payment to swiggy@okaxis.',
    });
    clock.set(at(3 * MIN));
    await services.mailSync.refresh();
    expect(walletCard.shown.map((r) => r.signalId)).toEqual([id('m1')]);
    expect(await repos.paymentSignals.get(id('c1'))).toMatchObject({ status: 'unassigned', amount: 9000, bankId: 'canara', accountLast4: '8765', payeeUpiId: 'swiggy@okaxis' });
  });

  it('the request carries the payment, its signal time, "Bank email" and the account', async () => {
    const { clock, services, walletCard } = await setup({ emails: [{ id: 'm1', ms: 0 }] });
    clock.set(at(3 * MIN));
    await services.mailSync.fetch('schedule', at(3 * MIN), 'background');
    expect(walletCard.shown).toEqual<CardRequest[]>([{
      signalId: id('m1'), source: 'email', amount: 20000, upiRef: REF, payeeUpiId: 'sharmatea@ybl', payeeName: 'SHARMA TEA STALL',
      signalAt: at(0), sourceLabel: 'Bank email', bankId: 'hdfc', accountLast4: '4321',
    }]);
  });

  it('an email already asked for in an earlier fetch is not asked again', async () => {
    const { clock, services, walletCard } = await setup({ emails: [{ id: 'm1', ms: 0 }] });
    clock.set(at(MIN));
    await services.mailSync.fetch('schedule', at(MIN), 'background');
    clock.set(at(5 * MIN));
    await services.mailSync.fetch('refresh', at(5 * MIN), 'background');
    expect(walletCard.shown.map((r) => r.signalId)).toEqual([id('m1')]);
  });

  // The same alert in both mailboxes asks once, also when the second copy is read by a later fetch
  // (it reached that mailbox late, or that mailbox waited out its pace). The native card cannot
  // tell: two bank emails are one source, so its duplicate rule never pairs them.
  it.each<{ case: string; later: Email; expected: string[] }>([
    { case: 'the same alert read from the second mailbox a fetch later: asks once', later: { id: 'x1', ms: 0 }, expected: [id('m1')] },
    { case: 'its copy without the reference, a fetch later: asks once', later: { id: 'x1', ms: 30 * SEC, ref: null }, expected: [id('m1')] },
    { case: 'another payment in the second mailbox a fetch later: asks', later: { id: 'x1', ms: 2 * MIN, ref: '634800000009' }, expected: [id('m1'), id('x1', 'mb2')] },
  ])('$case', async ({ later, expected }) => {
    const { clock, repos, services, walletCard } = await setup({ mailboxes: ['mb1', 'mb2'], emails: [{ id: 'm1', ms: 0 }] });
    clock.set(at(MIN));
    await services.mailSync.fetch('schedule', at(MIN), 'background');
    repos.mail.deliver('mb2', hdfcEmail(later));
    clock.set(at(3 * MIN));
    await services.mailSync.fetch('refresh', at(3 * MIN), 'background');
    expect(walletCard.shown.map((r) => r.signalId)).toEqual(expected);
  });

  it('a card that throws fails the fetch after the debit is queued, so the scan still places it', async () => {
    const { clock, services, walletCard } = await setup({ emails: [{ id: 'm1', ms: 0, vpa: 'swiggy@icici', name: 'SWIGGY' }] });
    walletCard.show = jest.fn().mockRejectedValue(new Error('card broke'));
    clock.set(at(MIN));
    await expect(services.mailSync.fetch('schedule', at(MIN), 'background')).rejects.toThrow('card broke');
    expect((await services.sms.scanAndMatch()).added.map((e) => e.walletId)).toEqual(['food']);
  });
});

// Design pass 1, wallet card queue: every eligible debit of one fetch goes to the card in one
// request, oldest first, so the card shows "1 of 3", "2 of 3", "3 of 3" in the order you paid.
describe('MailSyncService.fetch: one ordered request per fetch', () => {
  it.each<{ case: string; emails: Email[]; entries?: Entry[]; fetchMs: number; expected: string[][] }>([
    { case: 'nothing fresh: no request', emails: [{ id: 'm1', ms: 0 }], fetchMs: 25 * HOUR, expected: [] },
    { case: 'one fresh debit: one request of one', emails: [{ id: 'm1', ms: 0 }], fetchMs: 2 * MIN, expected: [[id('m1')]] },
    {
      case: 'three fresh debits read newest first: one request, oldest first',
      emails: [{ id: 'm3', ms: 2 * HOUR, ref: '634800000003' }, { id: 'm1', ms: 0, ref: '634800000001' }, { id: 'm2', ms: HOUR, ref: '634800000002' }],
      fetchMs: 3 * HOUR,
      expected: [[id('m1'), id('m2'), id('m3')]],
    },
    {
      case: 'two at the same second: ordered by id',
      emails: [{ id: 'm2', ms: 0, ref: '634800000002' }, { id: 'm1', ms: 0, ref: '634800000001' }],
      fetchMs: 2 * MIN,
      expected: [[id('m1'), id('m2')]],
    },
    {
      case: 'one blocked by a pending bapp payment between two fresh: the request skips it',
      emails: [{ id: 'm1', ms: -2 * HOUR, ref: '634800000001' }, { id: 'm2', ms: 0, ref: '634800000002' }, { id: 'm3', ms: HOUR, ref: '634800000003' }],
      entries: [pendingPayment(-MIN, 30000)],
      fetchMs: 2 * HOUR,
      expected: [[id('m1'), id('m3')]],
    },
  ])('$case', async ({ emails, entries, fetchMs, expected }) => {
    const { clock, services, walletCard } = await setup({ emails, entries });
    clock.set(at(fetchMs));
    await services.mailSync.fetch('schedule', at(fetchMs), 'background');
    expect(walletCard.batches.map((b) => b.map((r) => r.signalId))).toEqual(expected);
  });
});

// SPEC.md section 5 rule 5: a stale debit goes to its brand's wallet, else To review, and opens no
// card. Refresh fetches, then scans.
describe('MailSyncService.refresh: stale bank email debits', () => {
  it.each<{ case: string; email: Email; expected: { wallet: string | null; review: string[] } }>([
    { case: 'a brand: added to the first wallet with that tag', email: { id: 'm1', ms: 0, vpa: 'swiggy@icici', name: 'SWIGGY' }, expected: { wallet: 'food', review: [] } },
    { case: 'not a brand: To review', email: { id: 'm1', ms: 0 }, expected: { wallet: null, review: [id('m1')] } },
  ])('$case', async ({ email, expected }) => {
    const { clock, repos, services, walletCard } = await setup({ emails: [email] });
    clock.set(at(25 * HOUR));
    const { scan } = await services.mailSync.refresh();
    expect(walletCard.shown).toEqual([]);
    expect(scan.added.map((e) => e.walletId)).toEqual(expected.wallet === null ? [] : [expected.wallet]);
    expect((await repos.paymentSignals.listByStatus('unassigned')).map((s) => s.id)).toEqual(expected.review);
  });
});
