import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { MemoryWalletCardRepository } from '@/repositories/wallet-card/memory';
import { memoryRepositories } from '@/testing/services';
import type { CardAccess, CardChoice, InboxSms, MerchantMemory } from '@/types/payments';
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
  memory?: MerchantMemory[];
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
  for (const m of s.memory ?? []) await repos.merchants.upsert(m, NOW);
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
// bapp payment. 1: a card choice. 2: memory or brand. 3: To review.
describe('SmsService.scanAndMatch outside payments', () => {
  it.each<{ case: string; setup: Setup; expected: Record<string, Outcome>; memory?: Record<string, string | null>; choicesLeft: string[] }>([
    {
      case: 'unknown merchant, no choice: To review',
      setup: { inbox: [sms('s1')] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'remembered UPI ID, no choice: added to that wallet',
      setup: { inbox: [sms('s1', { upi: 'tea@okaxis' })], memory: [{ upiId: 'tea@okaxis', walletId: 'fun', lastName: 'Tea' }] },
      expected: { s1: { status: 'assigned', walletId: 'fun' } }, choicesLeft: [],
    },
    {
      case: 'brand in the UPI ID, no choice: added to the tagged wallet',
      setup: { inbox: [sms('s1', { upi: 'swiggy@icici' })] },
      expected: { s1: { status: 'assigned', walletId: 'food' } }, memory: { 'swiggy@icici': null }, choicesLeft: [],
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
      case: 'memory to an archived wallet falls to To review',
      setup: { inbox: [sms('s1', { upi: 'tea@okaxis' })], memory: [{ upiId: 'tea@okaxis', walletId: 'old', lastName: 'Tea' }] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'your card pick: added there and the UPI ID is remembered',
      setup: { inbox: [sms('s1', { upi: 'q123456@ybl' })], choices: [choice('c1', { walletId: 'fun' })] },
      expected: { s1: { status: 'assigned', walletId: 'fun' } }, memory: { 'q123456@ybl': 'fun' }, choicesLeft: [],
    },
    {
      case: 'your card pick beats memory and brand, and replaces the memory',
      setup: { inbox: [sms('s1', { upi: 'swiggy@icici' })], memory: [{ upiId: 'swiggy@icici', walletId: 'food', lastName: 'Swiggy' }], choices: [choice('c1', { walletId: 'other' })] },
      expected: { s1: { status: 'assigned', walletId: 'other' } }, memory: { 'swiggy@icici': 'other' }, choicesLeft: [],
    },
    {
      case: 'card pick for an SMS with no UPI ID: added, nothing remembered',
      setup: { inbox: [sms('s1', { upi: null, name: 'SHARMA TEA' })], choices: [choice('c1')] },
      expected: { s1: { status: 'assigned', walletId: 'fun' } }, choicesLeft: [],
    },
    {
      case: 'auto choice: added, memory not written',
      setup: { inbox: [sms('s1', { upi: 'zomato@hdfc' })], choices: [choice('c1', { walletId: 'food', by: 'auto' })] },
      expected: { s1: { status: 'assigned', walletId: 'food' } }, memory: { 'zomato@hdfc': null }, choicesLeft: [],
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
      // Another payee: the same payee name would now be placed by the name memory s1's choice taught.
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
      expected: { s1: { status: 'matched', walletId: 'food' } }, memory: { 'tea@okaxis': null }, choicesLeft: [],
    },
    {
      case: 'brand merchant while a bapp payment of another amount is pending: To review, not added (section 12)',
      setup: { inbox: [sms('s1', { upi: 'swiggy@icici', amount: '450.00' })], entries: [hold('p1', '2026-12-20T04:30:00.000Z')] },
      expected: { s1: { status: 'unassigned', walletId: null } }, choicesLeft: [],
    },
    {
      case: 'remembered merchant while a bapp payment is pending: To review',
      setup: { inbox: [sms('s1', { upi: 'chai@okaxis', amount: '450.00' })], memory: [{ upiId: 'chai@okaxis', walletId: 'fun', lastName: 'Chai' }], entries: [hold('p1', '2026-12-20T04:31:30.000Z')] },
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
  ])('$case', async ({ setup: s, expected, memory, choicesLeft }) => {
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
    for (const [upiId, walletId] of Object.entries(memory ?? {})) {
      expect((await repos.merchants.get(upiId))?.walletId ?? null).toBe(walletId);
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
    expect((await repos.merchants.get('q123456@ybl'))?.walletId).toBe('food');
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
    const { services, walletCard } = await setup({ memory: [{ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' }], settings: { askNewMerchants: false } });
    await services.sms.scanAndMatch();
    expect(walletCard.published).toMatchObject({
      enabled: true, askNewMerchants: false,
      wallets: [{ id: 'food', name: 'Food', icon: '*' }, { id: 'fun', name: 'Fun', icon: '*' }, { id: 'other', name: 'Other', icon: '*' }],
      memory: { 'tea@okaxis': 'food' }, holds: [],
    });
  });
});

// SPEC.md section 5: assigning an SMS a scan saved for To review remembers its payee UPI ID.
describe('To review after a scan: assign remembers the merchant', () => {
  it.each<{ case: string; inbox: InboxSms; expected: MerchantMemory | null }>([
    { case: 'with a UPI ID and name', inbox: sms('s1', { upi: 'q123456@ybl' }), expected: { upiId: 'q123456@ybl', walletId: 'other', lastName: 'q123456@ybl' } },
    { case: 'with no UPI ID nothing is remembered', inbox: sms('s1', { upi: null, name: 'SHARMA TEA' }), expected: null },
  ])('$case', async ({ inbox, expected }) => {
    const { services, repos } = await setup({ inbox: [inbox] });
    await services.sms.scanAndMatch();
    await services.review.assign('s1', 'other');
    const upiId = expected?.upiId ?? 'q123456@ybl';
    expect(await repos.merchants.get(upiId)).toEqual(expected);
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
    expect(walletCard.published?.holds).toEqual([{ amount: 20000, startedAt: '2026-12-20T04:30:00.000Z' }]);
    expect(walletCard.published?.brands.slice(0, 1)).toEqual([{ word: 'instamart', walletId: null }]);
    expect(walletCard.published?.brands).toContainEqual({ word: 'swiggy', walletId: 'food' });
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
      appNames: { gpay: 'GPay', phonepe: 'PhonePe', paytm: 'Paytm', cred: 'CRED', bhim: 'BHIM' },
      freshMs: 10 * 60_000,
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

  // SPEC.md section 5: each source follows its own setting, and the card places a signal with no
  // UPI ID by name memory. An archived wallet's name pick is left out.
  it.each<{ case: string; notificationsEnabled: boolean; names: { nameKey: string; walletId: string }[]; expected: { notificationsEnabled: boolean; nameMemory: Record<string, string> } }>([
    { case: 'notifications off, no names', notificationsEnabled: false, names: [], expected: { notificationsEnabled: false, nameMemory: {} } },
    {
      case: 'notifications on, name picks for active wallets only',
      notificationsEnabled: true,
      names: [{ nameKey: 'sharma tea stall', walletId: 'food' }, { nameKey: 'old shop', walletId: 'old' }],
      expected: { notificationsEnabled: true, nameMemory: { 'sharma tea stall': 'food' } },
    },
  ])('publishCardState sends $case', async ({ notificationsEnabled, names, expected }) => {
    const { services, walletCard, repos } = await setup({ settings: { notificationsEnabled } });
    for (const n of names) await repos.merchants.upsertName({ ...n, lastName: n.nameKey }, NOW);
    await services.sms.publishCardState();
    expect(walletCard.published).toMatchObject({ enabled: true, ...expected });
    expect(walletCard.published?.nameMemory).toEqual(expected.nameMemory);
  });
});
