// Red team of the duplicate layer (SPEC.md section 5: payments made outside bapp, rule 4, and the
// duplicate rule). A payment you make with bapp's Pay flow is already counted, so no signal for it
// may open the wallet card, whichever source reads it and whenever. Rule 4 used to know only pending
// payments: once the payment was confirmed (by its notification, SMS, Paid or the 30-minute
// auto-confirm) nothing stopped its bank email, or a late SMS, from opening a card. Each row below
// failed before the fix.
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryWalletCardRepository } from '@/repositories/wallet-card/memory';
import { memoryRepositories } from '@/testing/services';
import type { Entry, Wallet } from '@/types/ledger';
import type { Mailbox, MailMessage } from '@/types/mail';
import type { CardState } from '@/types/payments';

import { movableClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';
import type { FetchFrom } from './mail-sync';
import { buildCardState, cardBlock, cardedKeepMs, cardRemembers, type CardDecisionSignal, type CardVerdict } from './outside-card';
import { recordCardDecision, shouldOpenCard, type CardedSignal } from './signal-dedup';

const CONNECTED = '2026-12-01T00:00:00.000Z';
const T0 = Date.parse('2026-12-14T05:00:00.000Z'); // 10:30 in India: you tap Pay in bapp
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const REF = '634812345678';
const mailbox = (id: string): Mailbox => ({ id, address: `${id}@example.com`, state: 'connected', connectedAt: CONNECTED });
const emailId = (messageId: string, mailboxId = 'mb1') => `e-${mailboxId}-${messageId}`;

const WALLETS: Wallet[] = [
  { id: 'food', name: 'Food', icon: '*', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 100000, unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null },
  { id: 'other', name: 'Other', icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 0, unusedMoney: 'expire', period: 'monthly', isSystem: true, sortOrder: 9, archivedAt: null },
];

/** An HDFC UPI debit alert for ₹200, to Sharma Tea Stall by default. It prints only the date, so its signal time is the sent time, `ms` after T0. */
function hdfcEmail(id: string, ms: number, ref: string | null = REF, payee = 'sharmatea@ybl SHARMA TEA STALL'): MailMessage {
  const refLine = ref === null ? '' : ` Your UPI transaction reference number is ${ref}.`;
  return {
    id, from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: 'You have done a UPI txn. Check details!',
    body: `Dear Customer,\n\nRs.200.00 has been debited from account 4321 to VPA ${payee} on 14-12-26.${refLine}\n\nWarm Regards,\nHDFC Bank`,
    sentAt: at(ms), receivedAt: at(ms),
  };
}

/** The HDFC SMS for the same ₹200, `ms` after T0. */
const hdfcSms = (id: string, ms: number, ref = REF) => ({
  id, sender: 'AX-HDFCBK', receivedAt: at(ms),
  body: `Rs.200.00 debited from a/c **4321 to VPA sharmatea@ybl(UPI Ref No ${ref}). Not you? Call 18002586161`,
});

/** The Pay flow's pending debit: ₹200 to Sharma Tea Stall from Food, started at T0. */
const PAY: Entry = {
  id: 'pay', walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12', occurredAt: at(0), resolvedAt: null,
  source: 'qr', verification: null, merchantUpiId: 'sharmatea@ybl', merchantName: 'Sharma Tea Stall', merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false,
};

async function setup(emails: { id: string; ms: number; ref?: string | null; payee?: string }[], entries: Entry[] = [PAY]) {
  const clock = movableClock(at(0));
  const mail = new MemoryMailRepository([mailbox('mb1')]);
  const walletCard = new MemoryWalletCardRepository('ready');
  const repos = { ...memoryRepositories(), mail, walletCard };
  await repos.settings.set('onboardedAt', CONNECTED, at(0));
  for (const w of WALLETS) await repos.wallets.insert(w, at(0));
  for (const e of entries) await repos.entries.insert(e, at(0));
  for (const e of emails) mail.deliver('mb1', hdfcEmail(e.id, e.ms, e.ref, e.payee));
  const services = createServices(repos, { clock, ids: sequentialIds() });
  return { clock, repos, services, walletCard };
}

type Services = Awaited<ReturnType<typeof setup>>['services'];
type Clock = Awaited<ReturnType<typeof setup>>['clock'];
type Repos = Awaited<ReturnType<typeof setup>>['repos'];

/** How the Pay flow's payment left pending before its bank email was fetched. */
type Confirm = 'still pending' | 'notification' | 'sms' | 'paid' | 'auto-confirm';

/** Confirms the Pay flow payment the way `how` names, the way the app would while it is open. */
async function confirm(how: Confirm, { services, clock, repos }: { services: Services; clock: Clock; repos: Repos }): Promise<void> {
  if (how === 'notification') {
    // GPay posts its notification 20 s after Pay, while GPay is in front; bapp's next scan matches it.
    clock.set(at(20 * SEC));
    await services.simulator.simulateNotification(await services.simulator.sampleNotification(PAY.id));
  } else if (how === 'sms') {
    clock.set(at(30 * SEC));
    await services.simulator.simulate(hdfcSms('s1', 30 * SEC));
  } else if (how === 'paid') {
    clock.set(at(2 * MIN));
    await services.ledger.markPaid(PAY.id);
  } else if (how === 'auto-confirm') {
    // No signal in 30 minutes: a scan while bapp is open confirms it as "Not verified".
    clock.set(at(31 * MIN));
    await services.sms.scanAndMatch();
  }
  const expected = { 'still pending': ['pending', null], notification: ['confirmed', 'notification'], sms: ['confirmed', 'sms'], paid: ['confirmed', 'manual'], 'auto-confirm': ['confirmed', 'auto'] }[how];
  const entry = await repos.entries.get(PAY.id);
  if (entry?.status !== expected[0] || entry.verification !== expected[1]) throw new Error(`setup: ${how} left the payment ${entry?.status}/${entry?.verification}`);
}

// The user's bug. Pay flow at T0, its HDFC bank email sent 1 minute later, fetched later by the
// background job (bapp closed) or a foreground fetch. The email is the same payment, so the fetch
// must not ask the wallet card for it, whatever confirmed the payment first.
describe('SPEC.md section 5, rule 4: MailSyncService.fetch, the bank email of a payment made in bapp', () => {
  type Row = { case: string; how: Confirm; emailMs: number; fetchMs: number; from: FetchFrom };
  const rows = (from: FetchFrom): Row[] => [
    { case: `${from}: still pending, email 1 min after Pay, fetched at 5 min`, how: 'still pending', emailMs: MIN, fetchMs: 5 * MIN, from },
    { case: `${from}: confirmed by its GPay notification, email fetched 30 min later`, how: 'notification', emailMs: MIN, fetchMs: 30 * MIN, from },
    { case: `${from}: confirmed by its bank SMS, email fetched 30 min later`, how: 'sms', emailMs: MIN, fetchMs: 30 * MIN, from },
    { case: `${from}: marked Paid on the pending banner, email fetched 30 min later`, how: 'paid', emailMs: MIN, fetchMs: 30 * MIN, from },
    { case: `${from}: auto-confirmed at 31 min, email fetched at 35 min`, how: 'auto-confirm', emailMs: MIN, fetchMs: 35 * MIN, from },
    { case: `${from}: confirmed by notification, email fetched 5 hours later`, how: 'notification', emailMs: MIN, fetchMs: 5 * HOUR, from },
  ];

  const run = async ({ how, emailMs, fetchMs, from }: Row) => {
    const ctx = await setup([{ id: 'm1', ms: emailMs }]);
    const { clock, services, walletCard } = ctx;
    await confirm(how, ctx);
    clock.set(at(fetchMs));
    await services.mailSync.fetch('schedule', at(fetchMs), from);
    return walletCard.shown.map((r) => r.signalId);
  };

  it.each([...rows('background'), ...rows('foreground')])('$case: no card', async (row) => {
    expect(await run(row)).toEqual([]);
  });

  // Rule 4's window is 30 minutes from when the payment started. HDFC prints only the date, so the
  // email's signal time is its sent time; a bank that sends it 35 minutes late (still pending, bapp
  // closed, no scan in the background) opens a card for the same ₹200 that is pending in bapp.
  it.each<{ case: string; emailMs: number; expected: string[] }>([
    { case: 'still pending, email sent 35 min after Pay, fetched 5 min later: no card', emailMs: 35 * MIN, expected: [] },
    { case: 'still pending, email sent exactly 2 hours after Pay: no card', emailMs: 2 * HOUR, expected: [] },
    { case: 'still pending, email sent 2 hours and 1 s after Pay: asks', emailMs: 2 * HOUR + SEC, expected: [emailId('m1')] },
  ])('background: $case', async ({ emailMs, expected }) => {
    expect(await run({ case: '', how: 'still pending', emailMs, fetchMs: emailMs + 5 * MIN, from: 'background' })).toEqual(expected);
  });

  it('background: a ₹200 email to another payee 10 min after a confirmed ₹200 Pay: asks (control)', async () => {
    const ctx = await setup([{ id: 'm1', ms: 10 * MIN, payee: 'chaipoint@icici CHAI POINT' }]);
    await confirm('paid', ctx);
    ctx.clock.set(at(15 * MIN));
    await ctx.services.mailSync.fetch('schedule', at(15 * MIN), 'background');
    expect(ctx.walletCard.shown.map((r) => r.signalId)).toEqual([emailId('m1')]);
  });
});

// What happens after the card above opens and you pick Food. The scan must still count one payment.
describe('SPEC.md section 5, duplicate rule: the scan after a card for a bapp payment', () => {
  // The email pairs with the notification, so no second entry, but the choice is never used: it waits
  // a day, and the card subtracts it from Food's "left" on every card in between (waitingSpend).
  it('confirmed by notification, email 1 min after Pay, a card choice made for it: the choice is used up', async () => {
    const ctx = await setup([{ id: 'm1', ms: MIN }]);
    const { clock, services, walletCard } = ctx;
    await confirm('notification', ctx);
    clock.set(at(30 * MIN));
    await services.mailSync.fetch('schedule', at(30 * MIN), 'background');
    walletCard.addChoice({ id: 'c1', amount: 20000, upiRef: REF, payeeUpiId: 'sharmatea@ybl', receivedAt: at(MIN), walletId: 'food', by: 'user', decidedAt: at(31 * MIN) });
    clock.set(at(40 * MIN));
    await services.mailSync.refresh();
    expect(await walletCard.listChoices()).toEqual([]);
  });

  const foodDebits = async (repos: Repos) =>
    (await repos.entries.list({ walletId: 'food', direction: 'out', limit: 50, cursor: null })).items.filter((e) => e.kind === 'debit' && e.status !== 'cancelled').map((e) => e.amount);

  // The email is sent 40 minutes after Pay. The notification had no reference, so the email is past
  // the 10-minute pairing window and past the 30-minute match window. It used to open a card, and the
  // choice added a second ₹200 to Food. Now it asks nothing and waits in To review (SPEC.md section 5).
  it('confirmed by notification, email sent 40 min after Pay: no card, and one ₹200 entry', async () => {
    const ctx = await setup([{ id: 'm1', ms: 40 * MIN }]);
    const { clock, repos, services, walletCard } = ctx;
    await confirm('notification', ctx);
    clock.set(at(45 * MIN));
    await services.mailSync.fetch('schedule', at(45 * MIN), 'background');
    expect(walletCard.shown).toEqual([]);
    clock.set(at(50 * MIN));
    await services.mailSync.refresh();
    expect(await foodDebits(repos)).toEqual([20000]);
  });

  // The same with a brand payee: the scan used to add the late email to Food by brand, a second ₹200.
  it('Pay to Swiggy marked Paid, its email sent 40 min later: not added again by brand', async () => {
    const swiggy: Entry = { ...PAY, merchantUpiId: 'swiggy@icici', merchantName: 'Swiggy' };
    const ctx = await setup([{ id: 'm1', ms: 40 * MIN, payee: 'swiggy@icici SWIGGY' }], [swiggy]);
    const { clock, repos, services, walletCard } = ctx;
    await confirm('paid', ctx);
    clock.set(at(45 * MIN));
    await services.mailSync.fetch('schedule', at(45 * MIN), 'background');
    expect(walletCard.shown).toEqual([]);
    clock.set(at(50 * MIN));
    await services.mailSync.refresh();
    expect(await foodDebits(repos)).toEqual([20000]);
  });
});

// The native card (PaymentCard.enqueue, CardDecision.kt, RecentCards in SignalDedup.kt) runs the
// TypeScript rules below. `cardSees` copies its steps: block, then the duplicate rule, keeping a
// signal that opened a card or was held back for a bapp payment (`cardRemembers`). Two fixes each
// stop the later signal: the confirmed Pay flow payment stays a hold (rule 4), and the held-back
// first signal is kept, so the later one pairs with it.
describe('SPEC.md section 5, rule 4 and the duplicate rule: the native card, a signal for a bapp payment after the hold', () => {
  const state = (entries: Entry[], now: string): CardState =>
    buildCardState({ smsEnabled: true, notificationsEnabled: true, theme: 'dark', wallets: WALLETS, pending: entries, recent: entries, totals: [], accounts: [], picked: false, now });
  const PAID: Entry = { ...PAY, status: 'confirmed', verification: 'notification', resolvedAt: at(20 * SEC) };

  /** PaymentCard.enqueue with bapp closed: `RecentCards.decide(eligible = block == null, remember = remembers(block))`. */
  const cardSees = (signal: CardDecisionSignal, s: CardState, recent: CardedSignal[], now: string): { verdict: CardVerdict; recent: CardedSignal[] } => {
    const keep = cardedKeepMs(s.rules);
    const block = cardBlock(signal, s, now);
    const open = block === null && shouldOpenCard(signal, recent, now, keep);
    return { verdict: block ?? (open ? 'open' : 'carded'), recent: recordCardDecision(signal, recent, now, open || (block !== null && cardRemembers(block)), keep) };
  };

  const signal = (id: string, source: CardDecisionSignal['source'], ms: number, upiRef: string | null): CardDecisionSignal => ({
    id, source, amount: 20000, upiRef, payeeUpiId: source === 'notification' ? null : 'sharmatea@ybl', at: at(ms), bankId: source === 'email' ? 'hdfc' : null, accountLast4: source === 'email' ? '4321' : null,
  });

  type Row = { case: string; first: CardDecisionSignal; later: CardDecisionSignal; seenMs: number };
  const rows: Row[] = [
    { case: 'GPay notification blocked by the hold, payment confirmed, its bank SMS 3 min later', first: signal('n1', 'notification', 20 * SEC, null), later: signal('s1', 'sms', 3 * MIN, REF), seenMs: 3 * MIN },
    { case: 'GPay notification blocked by the hold, payment confirmed, its bank email fetched 30 min later', first: signal('n1', 'notification', 20 * SEC, null), later: signal('e1', 'email', MIN, REF), seenMs: 30 * MIN },
    { case: 'bank SMS blocked by the hold, payment confirmed, its bank email fetched 2 hours later', first: signal('s1', 'sms', 30 * SEC, REF), later: signal('e1', 'email', MIN, REF), seenMs: 2 * HOUR },
  ];

  it('the first signal while the payment is pending: blocked by the hold (control)', () => {
    expect(cardSees(signal('n1', 'notification', 20 * SEC, null), state([PAY], at(20 * SEC)), [], at(20 * SEC)).verdict).toBe('pending');
  });

  it('an outside payment whose notification opened a card, then its bank email: carded (control)', () => {
    const first = cardSees(signal('n1', 'notification', 20 * SEC, null), state([], at(20 * SEC)), [], at(20 * SEC));
    expect(first.verdict).toBe('open');
    expect(cardSees(signal('e1', 'email', MIN, REF), state([], at(30 * MIN)), first.recent, at(30 * MIN)).verdict).toBe('carded');
  });

  it.each(rows)('$case, the first signal kept: carded even with no hold left', ({ first, later, seenMs }) => {
    const firstSeen = cardSees(first, state([PAY], first.at), [], first.at);
    expect(firstSeen.verdict).toBe('pending');
    expect(cardSees(later, state([], at(seenMs)), firstSeen.recent, at(seenMs)).verdict).toBe('carded');
  });

  it.each(rows)('$case, nothing kept: the confirmed payment still holds it', ({ later, seenMs }) => {
    expect(cardSees(later, state([PAID], at(seenMs)), [], at(seenMs)).verdict).toBe('pending');
  });

  it('a confirmed Pay flow payment stays in the published holds', () => {
    expect(state([PAID], at(MIN)).holds).toEqual([{ amount: 20000, startedAt: at(0), pending: false, upiRef: null, payeeUpiId: 'sharmatea@ybl' }]);
  });
});

// The fetch asks the card without looking at saved signals. An outside payment whose SMS the scan
// already placed (its SMS card was stale: the phone was off, or the SMS came 15 minutes late) gets
// a card again from its bank email, though the email carries the same UPI reference.
describe('SPEC.md section 5, duplicate rule: MailSyncService.fetch, the bank email of an outside payment already saved', () => {
  it('SMS with the reference saved by a scan at 15 min, its email (same reference) fetched at 20 min: no card', async () => {
    const { clock, services, walletCard } = await setup([{ id: 'm1', ms: 0 }], []);
    clock.set(at(15 * MIN));
    await services.simulator.simulate(hdfcSms('s1', 0));
    clock.set(at(20 * MIN));
    await services.mailSync.fetch('schedule', at(20 * MIN), 'background');
    expect(walletCard.shown.map((r) => r.signalId)).toEqual([]);
  });

  // Tracked accounts: two signals naming different accounts are two payments, so the scan does not join them.
  it('a ₹200 SMS from account 1111 saved, an email with no reference from account 4321 a minute later: asks', async () => {
    const { clock, services, walletCard } = await setup([{ id: 'm1', ms: MIN, ref: null }], []);
    clock.set(at(15 * MIN));
    await services.simulator.simulate({ ...hdfcSms('s1', 0), body: hdfcSms('s1', 0).body.replace('**4321', '**1111') });
    clock.set(at(20 * MIN));
    await services.mailSync.fetch('schedule', at(20 * MIN), 'background');
    expect(walletCard.shown.map((r) => r.signalId)).toEqual([emailId('m1')]);
  });

  it('the same email with no SMS saved: asks (control)', async () => {
    const { clock, services, walletCard } = await setup([{ id: 'm1', ms: 0 }], []);
    clock.set(at(20 * MIN));
    await services.mailSync.fetch('schedule', at(20 * MIN), 'background');
    expect(walletCard.shown.map((r) => r.signalId)).toEqual([emailId('m1')]);
  });
});
