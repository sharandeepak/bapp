import type { Entry, EntryTotal, Wallet } from '@/types/ledger';
import type { CardChoice, CardState, CardWallet } from '@/types/payments';
import type { SignalSource } from '@/types/signals';

import { BRAND_WORDS } from './categories';
import { bappHolds, buildCardState, cardedKeepMs, cardFreshMs, cardRemembers, choiceForSms, choiceMatches, holdKeepMs, isFreshSignal, isOwnChoice, isStaleChoice, nearHold, type HoldSignal } from './outside-card';

const T = '2026-12-20T04:31:00.000Z';
const at = (ms: number) => new Date(Date.parse(T) + ms).toISOString();

function choice(id: string, over: Partial<CardChoice> = {}): CardChoice {
  return { id, amount: 20000, upiRef: null, payeeUpiId: null, receivedAt: T, walletId: 'food', by: 'user', decidedAt: T, ...over };
}

type Sms = { amount: number; upiRef: string | null; receivedAt: string };
const sms = (over: Partial<Sms> = {}): Sms => ({ amount: 20000, upiRef: null, receivedAt: T, ...over });

// SPEC.md section 5, payments made outside bapp: a choice belongs to an SMS by amount, then
// reference, else time within 2 minutes.
describe('choiceMatches', () => {
  it.each<{ case: string; choice: CardChoice; sms: Sms; expected: boolean }>([
    { case: 'same amount and reference, an hour apart', choice: choice('c', { upiRef: '612345678901' }), sms: sms({ upiRef: '612345678901', receivedAt: at(3_600_000) }), expected: true },
    { case: 'different references at the same time', choice: choice('c', { upiRef: '612345678901' }), sms: sms({ upiRef: '612345678902' }), expected: false },
    { case: 'different amount, same reference', choice: choice('c', { upiRef: '612345678901' }), sms: sms({ amount: 20001, upiRef: '612345678901' }), expected: false },
    { case: 'choice has no reference, 1 minute apart', choice: choice('c'), sms: sms({ upiRef: '612345678901', receivedAt: at(60_000) }), expected: true },
    { case: 'SMS has no reference, exactly 2 minutes apart', choice: choice('c', { upiRef: '612345678901' }), sms: sms({ receivedAt: at(120_000) }), expected: true },
    { case: 'no references, one past 2 minutes', choice: choice('c'), sms: sms({ receivedAt: at(120_001) }), expected: false },
    { case: 'SMS 2 minutes before the card', choice: choice('c'), sms: sms({ receivedAt: at(-120_000) }), expected: true },
    { case: 'SMS one past 2 minutes before the card', choice: choice('c'), sms: sms({ receivedAt: at(-120_001) }), expected: false },
    { case: 'no references, same time', choice: choice('c'), sms: sms(), expected: true },
    { case: 'different amount, same time', choice: choice('c'), sms: sms({ amount: 10000 }), expected: false },
  ])('$case', ({ choice: c, sms: s, expected }) => {
    expect(choiceMatches(c, s)).toBe(expected);
  });
});

// SPEC.md section 5: which waiting choice an SMS takes.
describe('choiceForSms', () => {
  it.each<{ case: string; choices: CardChoice[]; sms: Sms; expected: string | null }>([
    { case: 'no choices', choices: [], sms: sms(), expected: null },
    { case: 'no match', choices: [choice('a', { amount: 1 })], sms: sms(), expected: null },
    { case: 'one match', choices: [choice('a')], sms: sms(), expected: 'a' },
    { case: 'Skip is a choice too', choices: [choice('a', { walletId: null })], sms: sms(), expected: 'a' },
    { case: 'two matches: closest time wins', choices: [choice('far', { receivedAt: at(90_000) }), choice('near', { receivedAt: at(10_000) })], sms: sms(), expected: 'near' },
    { case: 'same distance: earlier decision wins', choices: [choice('late', { decidedAt: at(5_000) }), choice('early', { decidedAt: at(1_000) })], sms: sms(), expected: 'early' },
    { case: 'reference match beats a closer time-only match', choices: [choice('time'), choice('ref', { upiRef: '612345678901', receivedAt: at(100_000) })], sms: sms({ upiRef: '612345678901' }), expected: 'ref' },
  ])('$case', ({ choices, sms: s, expected }) => {
    expect(choiceForSms(choices, s)?.id ?? null).toBe(expected);
  });
});

// SPEC.md section 5: choices that match nothing for 1 day are dropped.
describe('isStaleChoice', () => {
  it.each<{ case: string; decidedAt: string; expected: boolean }>([
    { case: 'just made', decidedAt: T, expected: false },
    { case: 'exactly 1 day old', decidedAt: at(-86_400_000), expected: false },
    { case: 'one past 1 day', decidedAt: at(-86_400_001), expected: true },
    { case: 'decided in the future (clock moved back)', decidedAt: at(60_000), expected: false },
  ])('$case', ({ decidedAt, expected }) => {
    expect(isStaleChoice(choice('c', { decidedAt }), T)).toBe(expected);
  });
});

const wallet = (id: string, over: Partial<Wallet> = {}): Wallet => ({
  id, name: id, icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 100000, unusedMoney: 'expire',
  period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null, ...over,
});
const FOOD = wallet('food', { name: 'Food', icon: '🍜', categoryTag: 'food', sortOrder: 1 });
const FUN = wallet('fun', { name: 'Fun', icon: '🎬', sortOrder: 0 });
const OLD = wallet('old', { name: 'Old', archivedAt: '2026-11-01T00:00:00.000Z' });
const OTHER = wallet('other', { name: 'Other', icon: '•', monthlyAmount: 0, isSystem: true, sortOrder: 9 });
const pending = (id: string, over: Partial<Entry> = {}): Entry => ({
  id, walletId: 'food', kind: 'debit', status: 'pending', amount: 5000, periodKey: '2026-12', occurredAt: T, resolvedAt: null,
  source: 'qr', verification: null, merchantUpiId: null, merchantName: null, merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false, ...over,
});
const brandsTo = (to: Record<string, string>) => BRAND_WORDS.map(({ word, tag }) => ({ word, walletId: to[tag] ?? null }));
const FOOD_BRANDS = brandsTo({ food: 'food' });
const NO_BRANDS = brandsTo({});

// SPEC.md section 3 and 5: the copy the card reads without opening the app.
const total = (walletId: string, kind: EntryTotal['kind'], amount: number, over: Partial<EntryTotal> = {}): EntryTotal => ({
  walletId, kind, status: 'confirmed', periodKey: '2026-12', amount, count: 1, ...over,
});
const cw = (w: Wallet, over: Partial<CardWallet> = {}): CardWallet => ({
  id: w.id, name: w.name, icon: w.icon, accent: w.colorKey, left: 0, limit: w.monthlyAmount, spent: 0, rank: 0, isOther: w.isSystem, ...over,
});
type Input = Parameters<typeof buildCardState>[0];
const input = (over: Partial<Input> = {}): Input => ({
  smsEnabled: true, notificationsEnabled: true, theme: 'system', wallets: [], pending: [], recent: [], totals: [], accounts: [], picked: false, now: T, ...over,
});
/** 1 January 2027, 00:00 in India (tests run with TZ=Asia/Kolkata). */
const JAN_1 = '2026-12-31T18:30:00.000Z';
/** The rule numbers from SPEC.md section 5 and .scratch/payment-signals/spec.md, published for the card. */
const RULES: CardState['rules'] = {
  samePaymentMs: 600_000, holdBeforeMs: 1_800_000, holdAfterMs: 60_000, brandPrefixMin: 5,
  appNames: { gpay: 'GPay', phonepe: 'PhonePe', paytm: 'Paytm', cred: 'CRED', bhim: 'BHIM' }, freshMs: 600_000, emailFreshMs: 86_400_000, emailHoldBeforeMs: 7_200_000,
};
/** Bank SMS headers from SPEC.md section 5 (banks.ts), as the card reads them. */
const SMS_BANKS: CardState['smsBanks'] = {
  SBIUPI: 'sbi', SBIINB: 'sbi', SBIPSG: 'sbi', CBSSBI: 'sbi', ATMSBI: 'sbi', BOBTXN: 'bob', BOBSMS: 'bob', BOBCRD: 'bob', HDFCBK: 'hdfc', HDFCBN: 'hdfc',
  UNIONB: 'union', UBOI: 'union', PNBSMS: 'pnb', PUNBNK: 'pnb', CANBNK: 'canara', KOTAKB: 'kotak', KOTAK: 'kotak', AXISBK: 'axis', AXISB: 'axis',
  INDBNK: 'indian', ICICIB: 'icici', ICICIT: 'icici', BOIIND: 'boi', IDFCFB: 'idfc', INDUSB: 'indusind', YESBNK: 'yes', FEDBNK: 'federal',
};
const base = (over: Partial<CardState> = {}): CardState => ({
  enabled: true, notificationsEnabled: true, theme: 'system', resetsAt: JAN_1, wallets: [], brands: NO_BRANDS, holds: [], accounts: { picked: false, list: [] }, smsBanks: SMS_BANKS, rules: RULES, ...over,
});

describe('buildCardState', () => {
  it.each<{ case: string; input: Input; expected: CardState }>([
    {
      case: 'nothing set up',
      input: input({ smsEnabled: false }),
      expected: base({ enabled: false }),
    },
    {
      case: 'active wallets in sort order, archived left out, no spends: rank follows sort order',
      input: input({ wallets: [OTHER, FOOD, OLD, FUN] }),
      expected: base({
        wallets: [cw(FUN, { rank: 0 }), cw(FOOD, { rank: 1 }), cw(OTHER, { rank: 2, isOther: true })],
        brands: FOOD_BRANDS,
      }),
    },
    {
      case: 'theme passes through',
      input: input({ theme: 'dark' }),
      expected: base({ theme: 'dark' }),
    },
    {
      case: 'left: credits minus debits and expires plus adjusts; cancelled ignored; spent is this period only',
      input: input({
        wallets: [FOOD],
        totals: [
          total('food', 'credit', 600000),
          total('food', 'debit', 100000, { count: 3 }),
          total('food', 'debit', 20000, { status: 'pending' }),
          total('food', 'debit', 50000, { status: 'cancelled', count: 4 }),
          total('food', 'debit', 30000, { periodKey: '2026-11' }),
          total('food', 'expire', 10000),
          total('food', 'adjust', -5000),
        ],
      }),
      expected: base({ wallets: [cw(FOOD, { left: 435000, spent: 120000 })], brands: FOOD_BRANDS }),
    },
    {
      case: 'overspent wallet: left below zero',
      input: input({ wallets: [FOOD], totals: [total('food', 'credit', 10000), total('food', 'debit', 22000)] }),
      expected: base({ wallets: [cw(FOOD, { left: -12000, spent: 22000 })], brands: FOOD_BRANDS }),
    },
    {
      case: 'rank: most debits this period first, last period and cancelled do not count',
      input: input({
        wallets: [FUN, FOOD, OTHER],
        totals: [
          total('food', 'debit', 1000, { count: 2 }),
          total('other', 'debit', 1000, { count: 1 }),
          total('other', 'debit', 1000, { count: 1, status: 'pending' }),
          total('other', 'debit', 1000, { count: 1, status: 'cancelled' }),
          total('fun', 'debit', 1000, { count: 9, periodKey: '2026-11' }),
          total('fun', 'credit', 1000, { count: 9 }),
        ],
      }),
      expected: base({
        wallets: [
          cw(FUN, { rank: 2 }),
          cw(FOOD, { rank: 0, left: -1000, spent: 1000 }),
          cw(OTHER, { rank: 1, left: -2000, spent: 2000, isOther: true }),
        ],
        brands: FOOD_BRANDS,
      }),
    },
    {
      case: 'rank: pending debits count, credits do not',
      input: input({ wallets: [FUN, FOOD], totals: [total('food', 'debit', 1000, { status: 'pending' }), total('fun', 'credit', 1000, { count: 5 })] }),
      expected: base({ wallets: [cw(FUN, { rank: 1, left: 1000 }), cw(FOOD, { rank: 0, left: -1000, spent: 1000 })], brands: FOOD_BRANDS }),
    },
    {
      case: 'carry: last period credits and debits count toward left, not spent',
      input: input({
        wallets: [FOOD],
        totals: [total('food', 'credit', 100000, { periodKey: '2026-11' }), total('food', 'debit', 30000, { periodKey: '2026-11' }), total('food', 'credit', 100000)],
      }),
      expected: base({ wallets: [cw(FOOD, { left: 170000 })], brands: FOOD_BRANDS }),
    },
    {
      case: 'brand words skip an archived wallet with the tag',
      input: input({ wallets: [{ ...FOOD, archivedAt: '2026-11-01T00:00:00.000Z' }] }),
      expected: base(),
    },
    {
      case: 'rank: a tie keeps sort order',
      input: input({ wallets: [FUN, FOOD], totals: [total('food', 'debit', 1000), total('fun', 'debit', 1000)] }),
      expected: base({ wallets: [cw(FUN, { rank: 0, left: -1000, spent: 1000 }), cw(FOOD, { rank: 1, left: -1000, spent: 1000 })], brands: FOOD_BRANDS }),
    },
    {
      case: 'totals of an archived or unknown wallet are left out',
      input: input({ wallets: [FOOD, OLD], totals: [total('old', 'debit', 1000, { count: 5 }), total('gone', 'debit', 1000, { count: 5 })] }),
      expected: base({ wallets: [cw(FOOD)], brands: FOOD_BRANDS }),
    },
    {
      case: 'resetsAt: the last millisecond of December still resets on 1 January',
      input: input({ now: '2026-12-31T18:29:59.999Z' }),
      expected: base(),
    },
    {
      case: 'resetsAt: the first moment of January resets on 1 February',
      input: input({ now: JAN_1 }),
      expected: base({ resetsAt: '2027-01-31T18:30:00.000Z' }),
    },
    {
      case: '"Read payment notifications" off, "Read bank SMS" on',
      input: input({ notificationsEnabled: false }),
      expected: base({ notificationsEnabled: false }),
    },
    {
      case: '"Read payment notifications" on, "Read bank SMS" off',
      input: input({ smsEnabled: false, notificationsEnabled: true }),
      expected: base({ enabled: false, notificationsEnabled: true }),
    },
    {
      case: 'holds: pending debits only from the pending list',
      input: input({ pending: [pending('a', { amount: 20000, occurredAt: at(-60_000) }), pending('b', { kind: 'adjust' }), pending('c', { status: 'confirmed' })] }),
      expected: base({ holds: [{ amount: 20000, startedAt: at(-60_000), pending: true, upiRef: null, payeeUpiId: null }] }),
    },
    {
      case: 'holds: Pay flow payments confirmed within a day and 2 hours, with reference and UPI ID; not hand-added or outside ones',
      input: input({
        pending: [pending('a', { occurredAt: at(-60_000) })],
        recent: [
          pending('paid', { status: 'confirmed', verification: 'notification', merchantUpiId: 'tea@okaxis', upiRef: '634800000001', occurredAt: at(-3_600_000) }),
          pending('edge', { status: 'confirmed', verification: 'auto', occurredAt: at(-93_600_000) }),
          pending('old', { status: 'confirmed', verification: 'auto', occurredAt: at(-93_600_001) }),
          pending('hand', { status: 'confirmed', source: 'manual' }),
          pending('sms', { status: 'confirmed', source: 'sms' }),
          pending('gone', { status: 'cancelled' }),
        ],
      }),
      expected: base({
        holds: [
          { amount: 5000, startedAt: at(-60_000), pending: true, upiRef: null, payeeUpiId: null },
          { amount: 5000, startedAt: at(-93_600_000), pending: false, upiRef: null, payeeUpiId: null },
          { amount: 5000, startedAt: at(-3_600_000), pending: false, upiRef: '634800000001', payeeUpiId: 'tea@okaxis' },
        ],
      }),
    },
    {
      case: 'rule 6: tracked accounts in every state and the pick, without when each was first seen',
      input: input({
        picked: true,
        accounts: [
          { bankId: 'hdfc', last4: '4321', state: 'tracked', firstSeenAt: T },
          { bankId: 'hdfc', last4: '9876', state: 'ignored', firstSeenAt: T },
          { bankId: 'sbi', last4: '1111', state: 'undecided', firstSeenAt: T },
        ],
      }),
      expected: base({ accounts: { picked: true, list: [{ bankId: 'hdfc', last4: '4321', state: 'tracked' }, { bankId: 'hdfc', last4: '9876', state: 'ignored' }, { bankId: 'sbi', last4: '1111', state: 'undecided' }] } }),
    },
    {
      case: 'rule 6: before the first pick, accounts seen are still published',
      input: input({ accounts: [{ bankId: 'hdfc', last4: '4321', state: 'undecided', firstSeenAt: T }] }),
      expected: base({ accounts: { picked: false, list: [{ bankId: 'hdfc', last4: '4321', state: 'undecided' }] } }),
    },
  ])('$case', ({ input: i, expected }) => {
    expect(buildCardState(i)).toEqual(expected);
  });
});

// SPEC.md section 5 rule 4 and section 12: a pending bapp payment that started between 30 minutes
// before and 1 minute after the SMS, of any amount. card-rules.json (nearHold) has the rows for
// confirmed Pay flow payments and the email window.
describe('nearHold, with bappHolds of the pending list', () => {
  const sms: HoldSignal = { source: 'sms', amount: 20000, upiRef: null, payeeUpiId: null, at: T };
  it.each<{ case: string; pending: Entry[]; expected: boolean }>([
    { case: 'no pending payments', pending: [], expected: false },
    { case: 'started at the same time', pending: [pending('a')], expected: true },
    { case: 'different amount still counts', pending: [pending('a', { amount: 99900 })], expected: true },
    { case: 'started exactly 30 minutes before', pending: [pending('a', { occurredAt: at(-1_800_000) })], expected: true },
    { case: 'started one past 30 minutes before', pending: [pending('a', { occurredAt: at(-1_800_001) })], expected: false },
    { case: 'started exactly 1 minute after', pending: [pending('a', { occurredAt: at(60_000) })], expected: true },
    { case: 'started one past 1 minute after', pending: [pending('a', { occurredAt: at(60_001) })], expected: false },
    { case: 'confirmed payment is not a hold', pending: [pending('a', { status: 'confirmed' })], expected: false },
    { case: 'cancelled payment is not a hold', pending: [pending('a', { status: 'cancelled' })], expected: false },
    { case: 'pending adjust is not a hold', pending: [pending('a', { kind: 'adjust' })], expected: false },
  ])('$case', ({ pending: p, expected }) => {
    expect(nearHold(bappHolds(p, [], null), sms, RULES)).toBe(expected);
  });
});

// SPEC.md section 5 rule 4: how long the card's state lists a confirmed Pay flow payment.
describe('holdKeepMs', () => {
  it('a day (the email window) and 2 hours (the email hold window)', () => {
    expect(holdKeepMs(RULES)).toBe(93_600_000);
  });
});

// SPEC.md section 5, the duplicate rule on the card: which verdicts the card keeps.
describe('cardRemembers', () => {
  it.each<{ verdict: Parameters<typeof cardRemembers>[0]; expected: boolean }>([
    { verdict: 'open', expected: true },
    { verdict: 'pending', expected: true },
    { verdict: 'carded', expected: false },
    { verdict: 'stale', expected: false },
    { verdict: 'source-off', expected: false },
    { verdict: 'account', expected: false },
  ])('$verdict: $expected', ({ verdict, expected }) => {
    expect(cardRemembers(verdict)).toBe(expected);
  });
});

// SPEC.md section 5: a choice the card made for this very signal, used up when the signal joins a placed payment.
describe('isOwnChoice', () => {
  const sms = { amount: 20000, upiRef: '634800000001' as string | null, receivedAt: T };
  it.each<{ case: string; over: Partial<CardChoice>; signal?: Partial<typeof sms>; expected: boolean }>([
    { case: 'same amount and reference', over: { amount: 20000, upiRef: '634800000001', receivedAt: at(-120_000) }, expected: true },
    { case: 'other reference', over: { amount: 20000, upiRef: '634800000002', receivedAt: T }, expected: false },
    { case: 'the choice has a reference, the signal none', over: { amount: 20000, upiRef: '634800000001', receivedAt: T }, signal: { upiRef: null }, expected: false },
    { case: 'no reference on either, same signal time', over: { amount: 20000, upiRef: null, receivedAt: T }, signal: { upiRef: null }, expected: true },
    { case: 'no reference on either, 1 ms apart', over: { amount: 20000, upiRef: null, receivedAt: at(1) }, signal: { upiRef: null }, expected: false },
    { case: 'other amount', over: { amount: 20001, upiRef: '634800000001', receivedAt: T }, expected: false },
  ])('$case', ({ over, signal, expected }) => {
    expect(isOwnChoice(choice('c', over), { ...sms, ...signal })).toBe(expected);
  });
});

// SPEC.md section 5, rule 5: a bank email waits a day for its card, a bank SMS or UPI notification
// 10 minutes. Every source allows 10 minutes ahead of the phone clock.
describe('cardFreshMs', () => {
  it.each<{ case: string; source: SignalSource; expected: number }>([
    { case: 'bank SMS: 10 minutes', source: 'sms', expected: 600_000 },
    { case: 'UPI notification: 10 minutes', source: 'notification', expected: 600_000 },
    { case: 'bank email: 24 hours', source: 'email', expected: 86_400_000 },
  ])('$case', ({ source, expected }) => {
    expect(cardFreshMs(source, RULES)).toBe(expected);
  });
});

describe('isFreshSignal', () => {
  const MIN = 60_000;
  it.each<{ case: string; ageMs: number; freshMs: number; expected: boolean }>([
    { case: 'this moment', ageMs: 0, freshMs: 10 * MIN, expected: true },
    { case: 'exactly the window old', ageMs: 10 * MIN, freshMs: 10 * MIN, expected: true },
    { case: '1 ms past the window', ageMs: 10 * MIN + 1, freshMs: 10 * MIN, expected: false },
    { case: '23 hours old in a day window', ageMs: 23 * 60 * MIN, freshMs: 24 * 60 * MIN, expected: true },
    { case: '25 hours old in a day window', ageMs: 25 * 60 * MIN, freshMs: 24 * 60 * MIN, expected: false },
    { case: 'exactly 10 minutes ahead of the clock', ageMs: -10 * MIN, freshMs: 24 * 60 * MIN, expected: true },
    { case: '11 minutes ahead of the clock, even in a day window', ageMs: -11 * MIN, freshMs: 24 * 60 * MIN, expected: false },
  ])('$case', ({ ageMs, freshMs, expected }) => {
    expect(isFreshSignal(at(-ageMs), T, freshMs)).toBe(expected);
  });
});

// .scratch/design-pass-1/spec.md, duplicate rule: the card keeps a carded signal for the longest
// rule 5 window plus the duplicate window, so a late bank email still pairs with its SMS.
describe('cardedKeepMs', () => {
  it.each<{ case: string; rules: Pick<CardState['rules'], 'freshMs' | 'emailFreshMs' | 'samePaymentMs'>; expected: number }>([
    { case: 'published rules: a day and 10 minutes', rules: RULES, expected: 86_400_000 + 600_000 },
    { case: 'the longer window wins whichever source has it', rules: { freshMs: 900_000, emailFreshMs: 600_000, samePaymentMs: 600_000 }, expected: 1_500_000 },
  ])('$case', ({ rules, expected }) => {
    expect(cardedKeepMs(rules)).toBe(expected);
  });
});
