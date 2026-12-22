import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { MemoryWalletCardRepository } from '@/repositories/wallet-card/memory';
import { memoryRepositories } from '@/testing/services';
import type { CardAccess, CardChoice, InboxSms } from '@/types/payments';
import type { Entry, Wallet } from '@/types/ledger';
import type { Settings } from '@/types/settings';

import { fixedClock } from './clock';
import type { AppEvent } from './events';
import { sequentialIds } from './ids';
import { createServices } from './index';

const NOW = '2026-12-20T04:40:00.000Z';
const ONBOARDED = '2026-12-01T00:00:00.000Z';
const AT = '2026-12-20T04:31:00.000Z';

const wallet = (id: string, over: Partial<Wallet> = {}): Wallet => ({
  id, name: id, icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 100000, unusedMoney: 'expire',
  period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null, ...over,
});
const WALLETS = [
  wallet('food', { name: 'Food', categoryTag: 'food', sortOrder: 0 }),
  wallet('fun', { name: 'Fun', categoryTag: 'entertainment', sortOrder: 1 }),
  wallet('old', { name: 'Old', sortOrder: 2, archivedAt: '2026-11-01T00:00:00.000Z' }),
  wallet('other', { name: 'Other', isSystem: true, monthlyAmount: 0, sortOrder: 9 }),
];

/** A 12-digit UPI reference from the digits of an SMS id such as `s1`. */
const refOf = (id: string) => `6${id.replace(/\D/g, '').padStart(11, '0')}`;

/** HDFC format. `upi: null` gives the "Sent ... To NAME" format with no UPI ID. */
function sms(id: string, over: { at?: string; amount?: string; upi?: string | null; name?: string; ref?: string } = {}): InboxSms {
  const { at = AT, amount = '200.00', upi = 'q123456@ybl', name = 'SHOP', ref = refOf(id) } = over;
  const body = upi === null
    ? `Sent Rs.${amount}\nFrom HDFC Bank A/C *1234\nTo ${name}\nOn 20/12/26\nRef ${ref}\nNot You? SMS BLOCK UPI to 7308080808`
    : `Rs.${amount} debited from a/c **1234 on 20-12-26 to VPA ${upi}(UPI Ref No ${ref}). Not you? Call 18002586161`;
  return { id, sender: 'AX-HDFCBK', receivedAt: at, body };
}

function choice(id: string, over: Partial<CardChoice> = {}): CardChoice {
  return { id, amount: 20000, upiRef: null, payeeUpiId: null, receivedAt: AT, walletId: 'fun', by: 'user', decidedAt: AT, ...over };
}

type Setup = {
  settings?: Partial<Settings>;
  inbox?: InboxSms[];
  choices?: CardChoice[];
  entries?: Entry[];
  access?: CardAccess;
};

async function setup(s: Setup = {}) {
  const smsInbox = new MemorySmsInboxRepository('granted');
  const walletCard = new MemoryWalletCardRepository(s.access ?? 'ready');
  const repos = { ...memoryRepositories(), smsInbox, walletCard };
  const services = createServices(repos, { clock: fixedClock(NOW), ids: sequentialIds() });
  const settings: Partial<Settings> = { smsEnabled: true, onboardedAt: ONBOARDED, ...s.settings };
  for (const [key, value] of Object.entries(settings)) await repos.settings.set(key as keyof Settings, value as never, NOW);
  for (const w of WALLETS) await repos.wallets.insert(w, NOW);
  for (const e of s.entries ?? []) await repos.entries.insert(e, NOW);
  for (const m of s.inbox ?? []) smsInbox.simulate(m);
  for (const c of s.choices ?? []) walletCard.addChoice(c);
  const events: AppEvent[] = [];
  services.events.subscribe((e) => events.push(e));
  return { repos, services, events, smsInbox, walletCard };
}

type Outcome = { status: string; walletId: string | null };

/** A pending bapp payment of `amount` paise to `upi`, started at `at`. */
const hold = (id: string, at: string, amount = 20000, upi: string | null = 'tea@okaxis'): Entry => ({
  id, walletId: 'food', kind: 'debit', status: 'pending', amount, periodKey: '2026-12', occurredAt: at,
  resolvedAt: null, source: 'qr', verification: null, merchantUpiId: upi, merchantName: 'Tea', merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false,
});

// SPEC.md section 5, payments made outside bapp: what a scan does with a debit SMS that matches no
// bapp payment. 1: a card choice. 2: brand. 3: To review. Nothing is learned from any of them.
describe('SmsService.scanAndMatch outside payments', () => {
  it.each<{ case: string; setup: Setup; expected: Record<string, Outcome>; choicesLeft: string[] }>([
    {
      case: 'unknown merchant, no choice: To review',
      setup: { inbox: [sms('s1')] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'brand in the UPI ID, no choice: added to the tagged wallet',
      setup: { inbox: [sms('s1', { upi: 'swiggy@icici' })] },
      expected: { s1: { status: 'assigned', walletId: 'food' } }, choicesLeft: [],
    },
    {
      case: 'brand in the payee name with no UPI ID',
      setup: { inbox: [sms('s1', { upi: null, name: 'BOOKMYSHOW' })] },
      expected: { s1: { status: 'assigned', walletId: 'fun' } }, choicesLeft: [],
    },
    {
      case: 'brand with no wallet for its tag: To review, not Other',
      setup: { inbox: [sms('s1', { upi: 'uber@axis' })] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'a guess from a shop-type word is never added, though Food exists: To review',
      setup: { inbox: [sms('s1', { upi: null, name: 'SHARMA TEA STALL' })] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'a person whose name holds a shop name: To review',
      setup: { inbox: [sms('s1', { upi: null, name: 'WENDY S' })] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'your card pick: added there',
      setup: { inbox: [sms('s1', { upi: 'q123456@ybl' })], choices: [choice('c1', { walletId: 'fun' })] },
      expected: { s1: { status: 'assigned', walletId: 'fun' } }, choicesLeft: [],
    },
    {
      case: 'your card pick beats the brand',
      setup: { inbox: [sms('s1', { upi: 'swiggy@icici' })], choices: [choice('c1', { walletId: 'other' })] },
      expected: { s1: { status: 'assigned', walletId: 'other' } }, choicesLeft: [],
    },
    {
      case: 'card pick for an SMS with no UPI ID: added',
      setup: { inbox: [sms('s1', { upi: null, name: 'SHARMA TEA' })], choices: [choice('c1')] },
      expected: { s1: { status: 'assigned', walletId: 'fun' } }, choicesLeft: [],
    },
    {
      case: 'auto choice: added',
      setup: { inbox: [sms('s1', { upi: 'zomato@hdfc' })], choices: [choice('c1', { walletId: 'food', by: 'auto' })] },
      expected: { s1: { status: 'assigned', walletId: 'food' } }, choicesLeft: [],
    },
    {
      case: 'Skip: SMS ignored, no entry',
      setup: { inbox: [sms('s1')], choices: [choice('c1', { walletId: null })] },
      expected: { s1: { status: 'ignored', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'choice for an archived wallet is ignored; falls to rules 2 and 3',
      setup: { inbox: [sms('s1')], choices: [choice('c1', { walletId: 'old' })] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'choice matched by UPI reference an hour apart',
      setup: { inbox: [sms('s1')], choices: [choice('c1', { upiRef: refOf('s1'), receivedAt: '2026-12-20T03:31:00.000Z' })] },
      expected: { s1: { status: 'assigned', walletId: 'fun' } }, choicesLeft: [],
    },
    {
      case: 'choice with another amount stays for a later SMS',
      setup: { inbox: [sms('s1')], choices: [choice('c1', { amount: 99900 })] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: ['c1'],
    },
    {
      case: 'a choice is used once: the second SMS follows rule 3',
      setup: { inbox: [sms('s1', { upi: null }), sms('s2', { upi: null, name: 'OTHER SHOP', at: '2026-12-20T04:31:30.000Z' })], choices: [choice('c1')] },
      expected: { s1: { status: 'assigned', walletId: 'fun' }, s2: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'two SMS, two choices: each takes the closest',
      setup: {
        inbox: [sms('s1', { upi: null }), sms('s2', { upi: null, at: '2026-12-20T04:32:00.000Z' })],
        choices: [choice('late', { walletId: 'food', receivedAt: '2026-12-20T04:32:00.000Z' }), choice('early', { walletId: 'fun' })],
      },
      expected: { s1: { status: 'assigned', walletId: 'fun' }, s2: { status: 'assigned', walletId: 'food' } }, choicesLeft: [],
    },
    {
      case: 'stale choice that matched nothing is dropped',
      setup: { choices: [choice('c1', { amount: 1, decidedAt: '2026-12-19T04:39:59.999Z' })] },
      expected: {}, choicesLeft: [],
    },
    {
      case: 'choice exactly 1 day old is kept',
      setup: { choices: [choice('c1', { amount: 1, decidedAt: '2026-12-19T04:40:00.000Z' })] },
      expected: {}, choicesLeft: ['c1'],
    },
    {
      case: 'SMS matching a bapp payment ignores the card choice and uses it up',
      setup: {
        inbox: [sms('s1', { upi: 'tea@okaxis' })],
        choices: [choice('c1', { walletId: 'fun' })],
        entries: [{
          id: 'p1', walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12', occurredAt: '2026-12-20T04:30:00.000Z',
          resolvedAt: null, source: 'qr', verification: null, merchantUpiId: 'tea@okaxis', merchantName: 'Tea', merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false,
        }],
      },
      expected: { s1: { status: 'matched', walletId: 'food' } }, choicesLeft: [],
    },
    {
      case: 'brand merchant while a bapp payment of another amount is pending: To review, not added (section 12)',
      setup: { inbox: [sms('s1', { upi: 'swiggy@icici', amount: '450.00' })], entries: [hold('p1', '2026-12-20T04:30:00.000Z')] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'bapp payment pending but started one past 30 minutes before the SMS: brand applies',
      setup: { inbox: [sms('s1', { upi: 'swiggy@icici', amount: '450.00' })], entries: [hold('p1', '2026-12-20T04:00:59.999Z')] },
      expected: { s1: { status: 'assigned', walletId: 'food' } }, choicesLeft: [],
    },
    {
      case: 'bapp payment confirmed by its own SMS in the same read does not hold back another',
      setup: { inbox: [sms('s1', { upi: 'tea@okaxis' }), sms('s2', { upi: 'swiggy@icici', amount: '450.00' })], entries: [hold('p1', '2026-12-20T04:30:00.000Z')] },
      expected: { s1: { status: 'matched', walletId: 'food' }, s2: { status: 'assigned', walletId: 'food' } }, choicesLeft: [],
    },
    {
      case: 'card pick still applies while a bapp payment is pending',
      setup: { inbox: [sms('s1', { amount: '450.00' })], choices: [choice('c1', { amount: 45000 })], entries: [hold('p1', '2026-12-20T04:30:00.000Z')] },
      expected: { s1: { status: 'assigned', walletId: 'fun' } }, choicesLeft: [],
    },
    {
      case: 'Swiggy Instamart with no groceries wallet: To review, not Food',
      setup: { inbox: [sms('s1', { upi: null, name: 'SWIGGY INSTAMART' })] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'Read bank SMS off: nothing read, choices kept',
      setup: { settings: { smsEnabled: false }, inbox: [sms('s1')], choices: [choice('c1')] },
      expected: { s1: { status: 'none', walletId: null } }, choicesLeft: ['c1'],
    },
  ])('$case', async ({ setup: s, expected, choicesLeft }) => {
    const { services, repos, walletCard } = await setup(s);
    await services.sms.scanAndMatch();
    for (const [id, want] of Object.entries(expected)) {
      const row = await repos.paymentSignals.get(id);
      const entry = row?.entryId ? await repos.entries.get(row.entryId) : null;
      expect({ status: row?.status ?? 'none', walletId: entry?.walletId ?? null }).toEqual(want);
      if (row?.status === 'assigned') {
        expect(entry).toMatchObject({ kind: 'debit', status: 'confirmed', source: 'sms', verification: 'sms', amount: row.amount, smsId: id, upiRef: row.upiRef, occurredAt: row.receivedAt, resolvedAt: NOW });
      }
    }
    expect((await walletCard.listChoices()).map((c) => c.id).sort()).toEqual([...choicesLeft].sort());
  });

  it('result lists added and skipped SMS; events name the wallets', async () => {
    const { services, events } = await setup({
      inbox: [sms('s1', { upi: 'swiggy@icici' }), sms('s2', { amount: '50.00', at: '2026-12-20T04:35:00.000Z' }), sms('s3', { amount: '75.00', at: '2026-12-20T04:36:00.000Z' })],
      choices: [choice('c2', { amount: 5000, receivedAt: '2026-12-20T04:35:00.000Z', walletId: null })],
    });
    const result = await services.sms.scanAndMatch();
    expect(result.added.map((e) => [e.smsId, e.walletId])).toEqual([['s1', 'food']]);
    expect(result.skipped.map((s) => s.id)).toEqual(['s2']);
    expect(result.unassigned.map((s) => s.id)).toEqual(['s3']);
    expect(events).toContainEqual({ type: 'entries-changed', walletIds: ['food'] });
    expect(events).toContainEqual({ type: 'review-changed' });
  });

  it('a later choice applies to an SMS already waiting in To review', async () => {
    const { services, repos, walletCard } = await setup({ inbox: [sms('s1')] });
    await services.sms.scanAndMatch();
    expect((await repos.paymentSignals.get('s1'))?.status).toBe('unassigned');
    walletCard.addChoice(choice('c1', { walletId: 'food', payeeUpiId: 'q123456@ybl' }));
    const result = await services.sms.scanAndMatch();
    expect((await repos.paymentSignals.get('s1'))?.status).toBe('assigned');
    expect(result.added.map((e) => [e.smsId, e.walletId])).toEqual([['s1', 'food']]);
    await expect(walletCard.listChoices()).resolves.toEqual([]);
  });

  it('a later Skip ignores an SMS waiting in To review', async () => {
    const { services, repos, walletCard } = await setup({ inbox: [sms('s1')] });
    await services.sms.scanAndMatch();
    walletCard.addChoice(choice('c1', { walletId: null }));
    await services.sms.scanAndMatch();
    expect((await repos.paymentSignals.get('s1'))?.status).toBe('ignored');
  });

  it('every scan publishes the card state', async () => {
    const { services, walletCard } = await setup();
    await services.sms.scanAndMatch();
    expect(walletCard.published).toMatchObject({
      enabled: true,
      wallets: [{ id: 'food', name: 'Food', icon: '*' }, { id: 'fun', name: 'Fun', icon: '*' }, { id: 'other', name: 'Other', icon: '*' }],
      holds: [],
    });
    expect(Object.keys(walletCard.published ?? {})).not.toContain('memory');
  });
});

// Design pass 1: assigning an SMS from To review learns nothing. The next SMS to the same payee
// goes to To review again.
describe('To review after a scan: assign learns nothing', () => {
  it.each<{ case: string; payee: { upi: string | null; name: string } }>([
    { case: 'with a UPI ID', payee: { upi: 'q123456@ybl', name: 'SHOP' } },
    { case: 'with only a payee name', payee: { upi: null, name: 'SHARMA TEA' } },
  ])('$case', async ({ payee }) => {
    const { services, repos, smsInbox } = await setup({ inbox: [sms('s1', payee)] });
    await services.sms.scanAndMatch();
    await services.review.assign('s1', 'other');
    smsInbox.simulate(sms('s2', { ...payee, amount: '75.00', at: NOW }));
    await services.sms.scanAndMatch();
    expect((await repos.paymentSignals.get('s2'))?.status).toBe('unassigned');
  });
});

// SPEC.md section 5, payments made outside bapp: the state the card reads.
describe('SmsService.publishCardState', () => {
  it('publishCardState writes pending payments as holds', async () => {
    const { services, walletCard } = await setup({
      entries: [{
        id: 'p1', walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12', occurredAt: '2026-12-20T04:30:00.000Z',
        resolvedAt: null, source: 'qr', verification: null, merchantUpiId: null, merchantName: null, merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false,
      }],
    });
    await services.sms.publishCardState();
    expect(walletCard.published?.holds).toEqual([{ amount: 20000, startedAt: '2026-12-20T04:30:00.000Z', pending: true, upiRef: null, payeeUpiId: null }]);
    const walletFor = (brand: string) => walletCard.published?.shops.find((s) => s.brands.includes(brand))?.walletId;
    expect(walletFor('swiggy')).toBe('food');
    expect(walletFor('instamart')).toBeNull();
  });

  // .scratch/bank-email/issues/04: the card reads its rule numbers from the published state.
  it('publishCardState sends the rule numbers the card applies', async () => {
    const { services, walletCard } = await setup();
    await services.sms.publishCardState();
    expect(walletCard.published?.rules).toEqual({
      samePaymentMs: 10 * 60_000,
      holdBeforeMs: 30 * 60_000,
      holdAfterMs: 60_000,
      brandPrefixMin: 5,
      companyWords: ['pvt', 'private', 'ltd', 'limited', 'llp', 'india', 'inc', 'co'],
      appNames: { gpay: 'GPay', phonepe: 'PhonePe', paytm: 'Paytm', cred: 'CRED', bhim: 'BHIM' },
      freshMs: 10 * 60_000,
      emailFreshMs: 24 * 60 * 60_000,
      emailHoldBeforeMs: 2 * 60 * 60_000,
    });
  });

  // Ticket 16, rule 6: the card reads the tracked accounts and whether the first pick is done.
  it('publishCardState sends the tracked accounts and the pick', async () => {
    const { services, walletCard, repos } = await setup();
    await repos.trackedAccounts.noteSeen([{ bankId: 'hdfc', last4: '4321' }], '2026-12-01T00:00:00.000Z');
    await repos.trackedAccounts.setStates([{ bankId: 'hdfc', last4: '4321', state: 'tracked' }], '2026-12-01T00:00:00.000Z');
    await services.settings.set('trackedAccountsPicked', true);
    await services.sms.publishCardState();
    expect(walletCard.published?.accounts).toEqual({ picked: true, list: [{ bankId: 'hdfc', last4: '4321', state: 'tracked' }] });
    expect(walletCard.published?.smsBanks.HDFCBK).toBe('hdfc');
  });

  // SPEC.md D25: notification reading is off, so a setting saved as on before never reaches the card.
  it.each<{ case: string; notificationsEnabled: boolean }>([
    { case: 'never turned on', notificationsEnabled: false },
    { case: 'turned on before the switch-off', notificationsEnabled: true },
  ])('publishCardState sends notifications off: $case', async ({ notificationsEnabled }) => {
    const { services, walletCard } = await setup({ settings: { notificationsEnabled } });
    await services.sms.publishCardState();
    expect(walletCard.published).toMatchObject({ enabled: true, notificationsEnabled: false });
  });
});
