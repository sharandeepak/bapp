import { MemoryCameraRepository } from '@/repositories/camera/memory';
import { MemoryUpiAppsRepository } from '@/repositories/upi-apps/memory';
import { testServices } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { Entry, Wallet } from '@/types/ledger';
import type { ParsedQr } from '@/types/payments';
import type { UpiAppId } from '@/types/settings';

import type { AppEvent } from './events';
import type { Suggestion } from './payee';
import { canPrefill, prefillFillsAmount, quoteWallet, type HandOffResult, type ScanResult, type StartPaymentInput, type StartPaymentResult, type WalletQuote } from './payment-service';
import { parseUpiQr } from './upi-qr';

const NOW = '2026-12-01T04:30:00.000Z';

const wallet = (id: string, fields: Partial<Wallet> = {}): Wallet => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  icon: '*',
  colorKey: 'lavender',
  categoryTag: null,
  monthlyAmount: 100000,
  unusedMoney: 'expire',
  period: 'monthly',
  isSystem: false,
  sortOrder: 0,
  archivedAt: null,
  ...fields,
});

const credit = (walletId: string, amount: number): Entry => ({
  id: `credit-${walletId}`,
  walletId,
  kind: 'credit',
  status: 'confirmed',
  amount,
  periodKey: '2026-12',
  occurredAt: '2026-12-01T00:00:00.000Z',
  resolvedAt: null,
  source: 'cycle',
  verification: null,
  merchantUpiId: null,
  merchantName: null,
  merchantMcc: null,
  upiRef: null,
  smsId: null,
  note: null,
  overspend: false,
});

/** Food ₹1,000 (tag food), Fun ₹500, Old (archived) and Other ₹0. */
async function setup() {
  const t = testServices(NOW);
  const wallets = [
    wallet('food', { categoryTag: 'food', sortOrder: 0 }),
    wallet('fun', { categoryTag: 'entertainment', sortOrder: 1, monthlyAmount: 50000 }),
    wallet('old', { sortOrder: 2, archivedAt: '2026-11-01T00:00:00.000Z' }),
    wallet('other', { name: 'Other', isSystem: true, monthlyAmount: 0, sortOrder: 3 }),
  ];
  for (const w of wallets) await t.repos.wallets.insert(w, NOW);
  await t.repos.entries.insert(credit('food', 100000), NOW);
  await t.repos.entries.insert(credit('fun', 50000), NOW);
  const events: AppEvent[] = [];
  t.services.events.subscribe((e) => events.push(e));
  return { ...t, events };
}

function parsed(text: string): ParsedQr {
  const result = parseUpiQr(text);
  if (!result.ok) throw new Error(result.error);
  return result.qr;
}

const TEA = parsed('upi://pay?pa=Tea@OKAXIS&pn=Tea%20Stall&mc=5812');
const LOCKED = parsed('upi://pay?pa=shop@ybl&pn=Shop&am=150.00&mc=0000');
const SIGNED = parsed('upi://pay?pa=shop@ybl&pn=Shop&mc=5411&sign=AbC%3D%3D');
const SIGNED_LOCKED = parsed('upi://pay?pa=shop@ybl&pn=Shop&mc=5411&am=250.00&cu=INR&sign=AbC%3D%3D');
/** Where the memory QR image repository "writes" the PNG for `text`. */
const qrUri = (text: string) => `memory://qr/${encodeURIComponent(text)}.png`;

// SPEC.md section 4, step 3: what each wallet tile says before and after an amount is typed
describe('quoteWallet', () => {
  it.each<{ case: string; available: number; monthlyAmount?: number; amount: number | null; expected: WalletQuote }>([
    { case: 'no amount yet', available: 5000, amount: null, expected: { kind: 'left', amount: 5000 } },
    { case: 'zero amount counts as none', available: 5000, amount: 0, expected: { kind: 'left', amount: 5000 } },
    { case: 'empty wallet, no amount', available: 0, amount: null, expected: { kind: 'left', amount: 0 } },
    { case: 'already overspent, no amount', available: -6000, amount: null, expected: { kind: 'over', amount: 6000 } },
    { case: 'enough balance', available: 100000, amount: 20000, expected: { kind: 'left-after', amount: 80000 } },
    { case: 'exactly the balance', available: 20000, amount: 20000, expected: { kind: 'left-after', amount: 0 } },
    { case: 'one paisa short', available: 20000, amount: 20001, expected: { kind: 'short', amount: 1 } },
    { case: 'F2: Food ₹40 left, paying ₹200 is ₹160 short', available: 4000, amount: 20000, expected: { kind: 'short', amount: 16000 } },
    { case: 'overspent wallet is short by the debt too', available: -500, amount: 100, expected: { kind: 'short', amount: 600 } },
    { case: 'no monthly amount, no amount typed', available: 34000, monthlyAmount: 0, amount: null, expected: { kind: 'no-limit' } },
    { case: 'no monthly amount, spent below zero, is not over', available: -34000, monthlyAmount: 0, amount: null, expected: { kind: 'no-limit' } },
    { case: 'no monthly amount is never short', available: 0, monthlyAmount: 0, amount: 20000, expected: { kind: 'no-limit' } },
  ])('$case', ({ available, monthlyAmount = 100000, amount, expected }) => {
    expect(quoteWallet({ available, monthlyAmount }, amount)).toEqual(expected);
  });
});

// SPEC.md section 4, step 3 and section 6: wallets, suggestion and UPI apps for the Pay screen
describe('PaymentService.prepare', () => {
  it.each<{
    case: string;
    qr: ParsedQr;
    apps: UpiAppId[];
    preferred: UpiAppId | null;
    /** A payment to the same payee from this wallet, held before the Pay screen opens. */
    paidBefore?: string;
    expected: { chips: [string, number][]; suggestion: Partial<Suggestion>; apps: UpiAppId[]; app: UpiAppId | null };
  }>([
    {
      case: 'code suggests Food, archived wallets are hidden, chips carry balances',
      qr: TEA,
      apps: ['gpay', 'phonepe'],
      preferred: 'gpay',
      expected: { chips: [['food', 100000], ['fun', 50000], ['other', 0]], suggestion: { walletId: 'food', reason: 'code' }, apps: ['gpay', 'phonepe'], app: 'gpay' },
    },
    {
      case: 'a payee paid before into Fun is still suggested by its code: nothing is remembered',
      qr: TEA,
      paidBefore: 'fun',
      apps: [],
      preferred: null,
      expected: { chips: [['food', 100000], ['fun', 30000], ['other', 0]], suggestion: { walletId: 'food', reason: 'code' }, apps: [], app: null },
    },
    {
      case: 'personal code suggests nothing, never Other',
      qr: LOCKED,
      apps: ['bhim'],
      preferred: 'bhim',
      expected: { chips: [['food', 100000], ['fun', 50000], ['other', 0]], suggestion: { walletId: null, reason: 'unknown' }, apps: ['bhim'], app: 'bhim' },
    },
    {
      case: 'a brand in the name suggests its wallet when the code says nothing',
      qr: parsed('upi://pay?pa=order@hdfcbank&pn=Swiggy&mc=0000'),
      apps: ['gpay'],
      preferred: null,
      expected: { chips: [['food', 100000], ['fun', 50000], ['other', 0]], suggestion: { walletId: 'food', reason: 'brand' }, apps: ['gpay'], app: 'gpay' },
    },
    {
      case: 'a brand in the UPI ID wins over the code',
      qr: parsed('upi://pay?pa=bookmyshow@icici&mc=5812'),
      apps: ['gpay'],
      preferred: null,
      expected: { chips: [['food', 100000], ['fun', 50000], ['other', 0]], suggestion: { walletId: 'fun', reason: 'brand' }, apps: ['gpay'], app: 'gpay' },
    },
  ])('$case', async ({ qr, paidBefore, apps, preferred, expected }) => {
    const { services } = await setup();
    if (paidBefore) await services.payments.startPayment({ qr, walletId: paidBefore, amount: 20000, note: null });
    await services.settings.set('upiApps', apps);
    await services.settings.set('preferredUpiApp', preferred);

    const setupResult = await services.payments.prepare(qr);
    expect(setupResult.wallets.map((w) => [w.id, w.available])).toEqual(expected.chips);
    expect(setupResult.suggestion).toMatchObject(expected.suggestion);
    expect(setupResult.apps).toEqual(expected.apps);
    expect(setupResult.app).toEqual(expected.app);
    expect(setupResult.wallets.map((w) => w.monthlyAmount)).toEqual([100000, 50000, 0]);
  });

  it('a pending hold lowers the chip balance', async () => {
    const { services } = await setup();
    await services.payments.startPayment({ qr: TEA, walletId: 'food', amount: 30000, note: null });
    const { wallets } = await services.payments.prepare(TEA);
    expect(wallets.find((w) => w.id === 'food')?.available).toBe(70000);
  });
});

// SPEC.md section 4 step 3 and F2: the line on a tile is what startPayment decides, to the paisa
describe('quoteWallet agrees with startPayment', () => {
  it.each<{ case: string; walletId: string; spent?: number; amount: number; quote: WalletQuote; result: StartPaymentResult }>([
    { case: 'exactly the balance', walletId: 'food', amount: 100000, quote: { kind: 'left-after', amount: 0 }, result: { status: 'held', entryId: 'id-1' } },
    { case: 'one paisa short', walletId: 'food', amount: 100001, quote: { kind: 'short', amount: 1 }, result: { status: 'not-enough', walletName: 'Food', available: 100000, shortfall: 1 } },
    { case: 'already overspent', walletId: 'food', spent: 100100, amount: 500, quote: { kind: 'short', amount: 600 }, result: { status: 'not-enough', walletName: 'Food', available: -100, shortfall: 600 } },
    { case: 'Other has no limit', walletId: 'other', amount: 20000, quote: { kind: 'no-limit' }, result: { status: 'held', entryId: 'id-1' } },
  ])('$case', async ({ walletId, spent, amount, quote, result }) => {
    const t = await setup();
    if (spent) await t.repos.entries.insert({ ...credit('food', spent), id: 'spent', kind: 'debit', source: 'manual', verification: 'manual' }, NOW);
    const { wallets } = await t.services.payments.prepare(TEA);
    expect(quoteWallet(wallets.find((w) => w.id === walletId)!, amount)).toEqual(quote);
    expect(await t.services.payments.startPayment({ qr: TEA, walletId, amount, note: null })).toEqual(result);
  });
});

type StartCase = {
  case: string;
  input: Partial<StartPaymentInput>;
  expected: StartPaymentResult | { throws: string };
  entries: Partial<Entry>[];
  events: AppEvent[];
  /** A confirmed spend from Food before paying, so the balance can start below zero. */
  spent?: number;
};

const HOLD: Partial<Entry> = {
  walletId: 'food',
  kind: 'debit',
  status: 'pending',
  amount: 20000,
  periodKey: '2026-12',
  occurredAt: NOW,
  source: 'qr',
  merchantUpiId: 'Tea@OKAXIS',
  merchantName: 'Tea Stall',
  merchantMcc: '5812',
  overspend: false,
  verification: null,
};

// SPEC.md section 4 step 4, F2 (not-enough sheet), A6 (pay anyway). Paying learns no merchant (design pass 1).
describe('PaymentService.startPayment', () => {
  it.each<StartCase>([
    {
      case: 'enough balance holds a pending debit',
      input: {},
      expected: { status: 'held', entryId: 'id-1' },
      entries: [HOLD],
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'note is saved trimmed',
      input: { note: '  chai for team  ' },
      expected: { status: 'held', entryId: 'id-1' },
      entries: [{ ...HOLD, note: 'chai for team' }],
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'blank note is null',
      input: { note: '   ' },
      expected: { status: 'held', entryId: 'id-1' },
      entries: [{ ...HOLD, note: null }],
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'exactly the balance is enough',
      input: { amount: 100000 },
      expected: { status: 'held', entryId: 'id-1' },
      entries: [{ ...HOLD, amount: 100000 }],
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'one paisa over the balance returns not-enough and writes nothing',
      input: { amount: 100001 },
      expected: { status: 'not-enough', walletName: 'Food', available: 100000, shortfall: 1 },
      entries: [],
      events: [],
    },
    {
      case: 'bug 2: balance -₹1, paying ₹5 is ₹6 short, as Add expense says',
      input: { amount: 500 },
      entries: [],
      spent: 100100,
      expected: { status: 'not-enough', walletName: 'Food', available: -100, shortfall: 600 },
      events: [],
    },
    {
      case: 'Other with no monthly amount never asks and is not an overspend',
      input: { walletId: 'other', amount: 16000 },
      expected: { status: 'held', entryId: 'id-1' },
      entries: [{ ...HOLD, walletId: 'other', amount: 16000, overspend: false }],
      events: [{ type: 'entries-changed', walletIds: ['other'] }],
    },
    {
      case: 'Other with pay anyway is still not an overspend',
      input: { walletId: 'other', amount: 16000, payAnyway: true },
      expected: { status: 'held', entryId: 'id-1' },
      entries: [{ ...HOLD, walletId: 'other', amount: 16000, overspend: false }],
      events: [{ type: 'entries-changed', walletIds: ['other'] }],
    },
    {
      case: 'pay anyway holds with overspend',
      input: { walletId: 'fun', amount: 66000, payAnyway: true },
      expected: { status: 'held', entryId: 'id-1' },
      entries: [{ ...HOLD, walletId: 'fun', amount: 66000, overspend: true }],
      events: [{ type: 'entries-changed', walletIds: ['fun'] }],
    },
    {
      case: 'pay anyway with enough balance is not an overspend',
      input: { payAnyway: true },
      expected: { status: 'held', entryId: 'id-1' },
      entries: [HOLD],
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'locked amount is paid as set by the shop',
      input: { qr: LOCKED, walletId: 'food', amount: 15000 },
      expected: { status: 'held', entryId: 'id-1' },
      entries: [{ ...HOLD, amount: 15000, merchantUpiId: 'shop@ybl', merchantName: 'Shop', merchantMcc: '0000' }],
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'QR without a name holds with the UPI ID as the name',
      input: { qr: parsed('upi://pay?pa=Anon@ybl') },
      expected: { status: 'held', entryId: 'id-1' },
      entries: [{ ...HOLD, merchantUpiId: 'Anon@ybl', merchantName: null, merchantMcc: null }],
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'exactly the UPI limit is allowed',
      input: { amount: 10_000_000, payAnyway: true },
      expected: { status: 'held', entryId: 'id-1' },
      entries: [{ ...HOLD, amount: 10_000_000, overspend: true }],
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    { case: 'a changed locked amount is refused', input: { qr: LOCKED, amount: 15001 }, expected: { throws: 'The shop set this amount' }, entries: [], events: [] },
    { case: 'zero amount is refused', input: { amount: 0 }, expected: { throws: 'Enter an amount' }, entries: [], events: [] },
    { case: 'negative amount is refused', input: { amount: -100 }, expected: { throws: 'Enter an amount' }, entries: [], events: [] },
    { case: 'fraction of a paisa is refused', input: { amount: 10.5 }, expected: { throws: 'Enter an amount' }, entries: [], events: [] },
    { case: 'above the UPI limit is refused', input: { amount: 10_000_001, payAnyway: true }, expected: { throws: 'Amount above UPI limit' }, entries: [], events: [] },
    { case: 'archived wallet is refused', input: { walletId: 'old' }, expected: { throws: 'Pick a wallet' }, entries: [], events: [] },
    { case: 'unknown wallet is refused', input: { walletId: 'nope' }, expected: { throws: 'Pick a wallet' }, entries: [], events: [] },
  ])('$case', async ({ input, expected, entries, events, spent }) => {
    const t = await setup();
    if (spent) await t.repos.entries.insert({ ...credit('food', spent), id: 'spent', kind: 'debit', source: 'manual', verification: 'manual' }, NOW);
    const full: StartPaymentInput = { qr: TEA, walletId: 'food', amount: 20000, note: null, ...input };
    const run = t.services.payments.startPayment(full);

    if ('throws' in expected) await expect(run).rejects.toThrow(expected.throws);
    else await expect(run).resolves.toEqual(expected);

    const holds = (await t.repos.entries.listPending()).map((e) => ({ ...e }));
    expect(holds).toEqual(entries.map((e) => expect.objectContaining(e)));
    expect(t.events).toEqual(events);
  });

  it('a hold write failure throws and writes nothing', async () => {
    const t = await setup();
    t.repos.entries.insert = () => Promise.reject(new Error('disk full'));
    await expect(t.services.payments.startPayment({ qr: TEA, walletId: 'food', amount: 20000, note: null })).rejects.toThrow('disk full');
    expect(await t.repos.entries.listPending()).toEqual([]);
    expect(t.events).toEqual([]);
  });
});

// SPEC.md section 4 step 4 and section 10: open the UPI app, or tell the person to open it
describe('PaymentService.openUpiApp', () => {
  it.each<{ case: string; installed: UpiAppId[]; apps: UpiAppId[]; preferred: UpiAppId | null; choose: UpiAppId | undefined; expected: HandOffResult; opened: UpiAppId[] }>([
    { case: 'opens the preferred app', installed: ['gpay', 'phonepe'], apps: ['gpay', 'phonepe'], preferred: 'gpay', choose: undefined, expected: { opened: true, app: 'gpay', prefilled: false }, opened: ['gpay'] },
    { case: 'the app chosen for this payment wins', installed: ['gpay', 'phonepe'], apps: ['gpay', 'phonepe'], preferred: 'gpay', choose: 'phonepe', expected: { opened: true, app: 'phonepe', prefilled: false }, opened: ['phonepe'] },
    { case: 'no preferred app uses the first listed', installed: ['paytm'], apps: ['paytm', 'gpay'], preferred: null, choose: undefined, expected: { opened: true, app: 'paytm', prefilled: false }, opened: ['paytm'] },
    {
      case: 'app that cannot open says to open it yourself',
      installed: [],
      apps: ['gpay'],
      preferred: 'gpay',
      choose: undefined,
      expected: { opened: false, app: 'gpay', message: 'Open GPay yourself and scan the QR' },
      opened: [],
    },
    { case: 'CRED fallback names CRED', installed: [], apps: [], preferred: null, choose: 'cred', expected: { opened: false, app: 'cred', message: 'Open CRED yourself and scan the QR' }, opened: [] },
    { case: 'no app set up at all', installed: ['gpay'], apps: [], preferred: null, choose: undefined, expected: { opened: false, app: null, message: 'Open your UPI app and scan the QR' }, opened: [] },
  ])('$case', async ({ installed, apps, preferred, choose, expected, opened }) => {
    const t = testServices(NOW);
    const upi = new MemoryUpiAppsRepository(installed);
    t.repos.upiApps = upi;
    const { services } = t;
    await services.settings.set('upiApps', apps);
    await services.settings.set('preferredUpiApp', preferred);

    expect(await services.payments.openUpiApp(choose)).toEqual(expected);
    expect(upi.opened).toEqual(opened);
    expect(upi.prefilled).toEqual([]);
  });
});

// SPEC.md section 4 step 4: open the UPI app with the payee and amount filled in, else fall back to scanning
describe('PaymentService.openUpiApp with prefill', () => {
  const TEA_QUERY = 'pa=Tea@OKAXIS&pn=Tea%20Stall&mc=5812&am=200.00&cu=INR';
  it.each<{
    case: string;
    installed: UpiAppId[];
    prefillWorks: boolean;
    qr: ParsedQr;
    amount: number;
    note: string;
    expected: HandOffResult;
    prefilled: { app: UpiAppId; query: string }[];
    opened: UpiAppId[];
    /** Null: no app chosen for this payment. */
    choose?: UpiAppId | null;
    /** False: the app takes no image, like Paytm. */
    imageWorks?: boolean;
    images?: { app: UpiAppId; uri: string }[];
    preferred?: UpiAppId | null;
    apps?: UpiAppId[];
  }>([
    { case: 'opens CRED with the amount filled in', installed: ['cred'], prefillWorks: true, choose: 'cred', qr: TEA, amount: 20000, note: '', expected: { opened: true, app: 'cred', prefilled: true }, prefilled: [{ app: 'cred', query: TEA_QUERY }], opened: [] },
    { case: 'opens BHIM with the amount filled in', installed: ['bhim'], prefillWorks: true, choose: 'bhim', qr: TEA, amount: 20000, note: '', expected: { opened: true, app: 'bhim', prefilled: true }, prefilled: [{ app: 'bhim', query: TEA_QUERY }], opened: [] },
    { case: 'GPay gets the QR image with the amount drawn in, never a link', installed: ['gpay'], prefillWorks: true, qr: TEA, amount: 20000, note: '', expected: { opened: true, app: 'gpay', prefilled: true }, prefilled: [], opened: [], images: [{ app: 'gpay', uri: qrUri(`upi://pay?${TEA_QUERY}`) }] },
    { case: 'GPay image carries the note as tn', installed: ['gpay'], prefillWorks: true, qr: TEA, amount: 20000, note: 'Chai', expected: { opened: true, app: 'gpay', prefilled: true }, prefilled: [], opened: [], images: [{ app: 'gpay', uri: qrUri(`upi://pay?${TEA_QUERY}&tn=Chai`) }] },
    { case: 'GPay gets a signed QR unchanged, so you type the amount there', installed: ['gpay'], prefillWorks: true, qr: SIGNED, amount: 20000, note: '', expected: { opened: true, app: 'gpay', prefilled: false }, prefilled: [], opened: [], images: [{ app: 'gpay', uri: qrUri(SIGNED.raw) }] },
    { case: 'GPay gets a signed, shop-set QR unchanged, with its amount', installed: ['gpay'], prefillWorks: true, qr: SIGNED_LOCKED, amount: 25000, note: 'Chai', expected: { opened: true, app: 'gpay', prefilled: true }, prefilled: [], opened: [], images: [{ app: 'gpay', uri: qrUri(SIGNED_LOCKED.raw) }] },
    { case: 'GPay refusing the image falls back to opening it to scan', installed: ['gpay'], prefillWorks: true, imageWorks: false, qr: TEA, amount: 20000, note: '', expected: { opened: true, app: 'gpay', prefilled: false }, prefilled: [], opened: ['gpay'] },
    { case: 'Paytm refuses links from other apps ("UPI risk policy"), so it opens to scan', installed: ['paytm'], prefillWorks: true, choose: 'paytm', qr: TEA, amount: 20000, note: '', expected: { opened: true, app: 'paytm', prefilled: false }, prefilled: [], opened: ['paytm'] },
    { case: 'PhonePe opens to scan', installed: ['phonepe'], prefillWorks: true, choose: 'phonepe', qr: TEA, amount: 20000, note: '', expected: { opened: true, app: 'phonepe', prefilled: false }, prefilled: [], opened: ['phonepe'] },
    { case: 'the note goes along as tn', installed: ['cred'], prefillWorks: true, choose: 'cred', qr: TEA, amount: 20000, note: 'Chai', expected: { opened: true, app: 'cred', prefilled: true }, prefilled: [{ app: 'cred', query: `${TEA_QUERY}&tn=Chai` }], opened: [] },
    {
      case: "shop-set amount goes out as the shop wrote it",
      installed: ['cred'],
      prefillWorks: true,
      choose: 'cred',
      qr: LOCKED,
      amount: 15000,
      note: '',
      expected: { opened: true, app: 'cred', prefilled: true },
      prefilled: [{ app: 'cred', query: 'pa=shop@ybl&pn=Shop&am=150.00&mc=0000&cu=INR' }],
      opened: [],
    },
    { case: 'payment link refused falls back to opening the app to scan', installed: ['cred'], prefillWorks: false, choose: 'cred', qr: TEA, amount: 20000, note: '', expected: { opened: true, app: 'cred', prefilled: false }, prefilled: [], opened: ['cred'] },
    { case: 'app missing says to open it yourself', installed: [], prefillWorks: true, qr: TEA, amount: 20000, note: '', expected: { opened: false, app: 'gpay', message: 'Open GPay yourself and scan the QR' }, prefilled: [], opened: [] },
    { case: 'no app chosen prefills the preferred app', installed: ['gpay', 'cred'], prefillWorks: true, choose: null, preferred: 'cred', apps: ['gpay', 'cred'], qr: TEA, amount: 20000, note: '', expected: { opened: true, app: 'cred', prefilled: true }, prefilled: [{ app: 'cred', query: TEA_QUERY }], opened: [] },
    { case: 'no UPI app set up says to open one', installed: ['gpay'], prefillWorks: true, choose: null, apps: [], qr: TEA, amount: 20000, note: '', expected: { opened: false, app: null, message: 'Open your UPI app and scan the QR' }, prefilled: [], opened: [] },
  ])('$case', async ({ installed, prefillWorks, imageWorks = true, choose = 'gpay', preferred = null, apps = ['gpay'], qr, amount, note, expected, prefilled, opened, images = [] }) => {
    const t = testServices(NOW);
    const upi = new MemoryUpiAppsRepository(installed, prefillWorks, imageWorks);
    t.repos.upiApps = upi;
    await t.services.settings.set('upiApps', apps);
    await t.services.settings.set('preferredUpiApp', preferred);

    expect(await t.services.payments.openUpiApp(choose ?? undefined, { qr, amount, note })).toEqual(expected);
    expect(upi.prefilled).toEqual(prefilled);
    expect(upi.opened).toEqual(opened);
    expect(upi.images).toEqual(images);
    // The hold is made once, by startPayment. Opening the app writes no entry.
    expect((await t.repos.entries.listPending())).toEqual([]);
  });

  it('an amount that is not positive whole paise is an error, not a silent scan', async () => {
    const t = testServices(NOW);
    t.repos.upiApps = new MemoryUpiAppsRepository(['cred']);
    await expect(t.services.payments.openUpiApp('cred', { qr: TEA, amount: 0, note: '' })).rejects.toThrow('Payment amount must be positive whole paise');
  });

  it('GPay opens to scan when the QR image cannot be drawn or written, so the hold is never stranded', async () => {
    const t = testServices(NOW);
    const upi = new MemoryUpiAppsRepository(['gpay']);
    t.repos.upiApps = upi;
    t.repos.qrImage.renderToFile = async () => {
      throw new Error('The amount of data is too big to be stored in a QR Code');
    };
    expect(await t.services.payments.openUpiApp('gpay', { qr: TEA, amount: 20000, note: '' })).toEqual({ opened: true, app: 'gpay', prefilled: false });
    expect(upi.images).toEqual([]);
    expect(upi.opened).toEqual(['gpay']);
  });
});

// SPEC.md section 4 step 4: an app that takes the amount opens at once; for the others the overlay shows first
describe('prefillFillsAmount', () => {
  it.each<{ case: string; app: UpiAppId | null; qr: ParsedQr; amount: number; expected: boolean }>([
    { case: 'CRED link sets am', app: 'cred', qr: TEA, amount: 20000, expected: true },
    { case: 'BHIM link sets am', app: 'bhim', qr: TEA, amount: 20000, expected: true },
    { case: 'GPay image draws am into a plain QR', app: 'gpay', qr: TEA, amount: 20000, expected: true },
    { case: 'GPay image keeps a shop-set amount', app: 'gpay', qr: LOCKED, amount: 15000, expected: true },
    { case: 'GPay gets a signed QR with no amount unchanged: you type it there', app: 'gpay', qr: SIGNED, amount: 20000, expected: false },
    { case: 'GPay gets a signed QR whose amount the shop set', app: 'gpay', qr: SIGNED_LOCKED, amount: 25000, expected: true },
    { case: 'CRED link adds am to a signed QR with no amount', app: 'cred', qr: SIGNED, amount: 20000, expected: true },
    { case: 'Paytm opens to scan', app: 'paytm', qr: TEA, amount: 20000, expected: false },
    { case: 'PhonePe opens to scan', app: 'phonepe', qr: TEA, amount: 20000, expected: false },
    { case: 'no app set up', app: null, qr: TEA, amount: 20000, expected: false },
  ])('$case', ({ app, qr, amount, expected }) => {
    expect(prefillFillsAmount(app, { qr, amount, note: '' })).toBe(expected);
  });
});

// SPEC.md section 4: which UPI apps accept a payment link opened by another app
describe('canPrefill', () => {
  it.each<{ case: string; app: UpiAppId | null; expected: boolean }>([
    { case: 'CRED accepts a link', app: 'cred', expected: true },
    { case: 'BHIM accepts a link', app: 'bhim', expected: true },
    { case: 'GPay takes the QR image with the amount', app: 'gpay', expected: true },
    { case: 'Paytm refuses a link', app: 'paytm', expected: false },
    { case: 'PhonePe scans', app: 'phonepe', expected: false },
    { case: 'no app set up', app: null, expected: false },
  ])('$case', ({ app, expected }) => {
    expect(canPrefill(app)).toBe(expected);
  });
});

// SPEC.md section 4 step 2: camera, gallery and a typed or pasted link all end in a parsed QR or an error
describe('PaymentService scan sources', () => {
  const GOOD = 'upi://pay?pa=tea@okaxis&pn=Tea';

  it.each<{ case: string; text: string; expected: ScanResult }>([
    { case: 'camera string parses', text: GOOD, expected: { status: 'parsed', qr: parsed(GOOD) } },
    { case: 'camera string that is not UPI', text: 'https://example.com', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'over-limit QR is invalid', text: 'upi://pay?pa=a@b&am=200000', expected: { status: 'invalid', error: 'over_limit' } },
  ])('scanText: $case', async ({ text, expected }) => {
    const { services } = testServices(NOW);
    expect(services.payments.scanText(text)).toEqual(expected);
  });

  it.each<{ case: string; text: string; expected: ScanResult }>([
    { case: 'UPI link parses', text: GOOD, expected: { status: 'parsed', qr: parsed(GOOD) } },
    { case: 'surrounding whitespace from a paste is trimmed', text: `  ${GOOD}\n`, expected: { status: 'parsed', qr: parsed(GOOD) } },
    { case: 'empty field', text: '', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'blank field', text: '   ', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'other text', text: 'hello', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'over-limit link is invalid', text: ' upi://pay?pa=a@b&am=200000 ', expected: { status: 'invalid', error: 'over_limit' } },
    { case: 'typed UPI ID becomes a pay link', text: 'tea@okaxis', expected: { status: 'parsed', qr: parsed('upi://pay?pa=tea@okaxis') } },
    { case: 'typed UPI ID keeps its case, whitespace trimmed', text: ' Tea.Stall-1@okhdfcbank\n', expected: { status: 'parsed', qr: parsed('upi://pay?pa=Tea.Stall-1@okhdfcbank') } },
    { case: 'phone-number UPI ID', text: '9876543210@ybl', expected: { status: 'parsed', qr: parsed('upi://pay?pa=9876543210@ybl') } },
    { case: 'UPI ID with no handle', text: 'tea@', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'UPI ID with no name', text: '@okaxis', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'UPI ID with a space inside', text: 'tea stall@okaxis', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'two @ signs', text: 'tea@ok@axis', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'query characters are not a UPI ID', text: 'tea@okaxis&am=5', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'merchant UPI ID with dots, digits and a long handle', text: 'paytmqr281005050101.abcd@paytm', expected: { status: 'parsed', qr: parsed('upi://pay?pa=paytmqr281005050101.abcd@paytm') } },
    { case: 'merchant UPI ID with a hyphen and underscore', text: 'gpay-1122334455_shop@okbizaxis', expected: { status: 'parsed', qr: parsed('upi://pay?pa=gpay-1122334455_shop@okbizaxis') } },
    { case: 'handle with a digit after the first letter', text: 'tea@s2b', expected: { status: 'parsed', qr: parsed('upi://pay?pa=tea@s2b') } },
    { case: 'one-character name', text: 'a@ybl', expected: { status: 'parsed', qr: parsed('upi://pay?pa=a@ybl') } },
    { case: 'name that starts with a dot', text: '.tea@ybl', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'name that is only a hyphen', text: '-@ybl', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'handle that starts with a digit', text: 'tea@1bank', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'email address is not a UPI ID', text: 'tea@gmail.com', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'percent-encoded @ is not a UPI ID', text: 'tea%40okaxis', expected: { status: 'invalid', error: 'not_upi' } },
    { case: 'link without a payee is still missing_payee', text: 'upi://pay?pn=Tea', expected: { status: 'invalid', error: 'missing_payee' } },
  ])('scanLink: $case', ({ text, expected }) => {
    const { services } = testServices(NOW);
    expect(services.payments.scanLink(text)).toEqual(expected);
  });

  // The Pay route re-parses `qr.raw`, then hands it to the UPI app, so a typed UPI ID must survive both.
  // CRED takes a payment link; GPay gets an image instead (see openUpiApp above).
  it.each<{ case: string; text: string; query: string }>([
    { case: 'typed UPI ID', text: ' tea@okaxis ', query: 'pa=tea@okaxis&am=200.00&cu=INR' },
    { case: 'pasted link', text: GOOD, query: 'pa=tea@okaxis&pn=Tea&am=200.00&cu=INR' },
  ])('scanLink hands off: $case', async ({ text, query }) => {
    const t = testServices(NOW);
    const upi = new MemoryUpiAppsRepository(['cred']);
    t.repos.upiApps = upi;
    const scan = t.services.payments.scanLink(text);
    if (scan.status !== 'parsed') throw new Error(scan.status);
    expect(t.services.payments.scanText(scan.qr.raw)).toEqual(scan);
    expect(await t.services.payments.openUpiApp('cred', { qr: scan.qr, amount: 20000, note: '' })).toEqual({ opened: true, app: 'cred', prefilled: true });
    expect(upi.prefilled).toEqual([{ app: 'cred', query }]);
  });

  it.each<{ case: string; codes: Record<string, string>; picked: string | null; expected: ScanResult }>([
    { case: 'picked image with a UPI QR', codes: { 'file://a.png': GOOD }, picked: 'file://a.png', expected: { status: 'parsed', qr: parsed(GOOD) } },
    { case: 'picker cancelled', codes: {}, picked: null, expected: { status: 'cancelled' } },
    { case: 'image with no QR', codes: {}, picked: 'file://b.png', expected: { status: 'no-qr' } },
    { case: 'image with a non-UPI QR', codes: { 'file://c.png': 'WIFI:S:home;;' }, picked: 'file://c.png', expected: { status: 'invalid', error: 'not_upi' } },
  ])('scanImage: $case', async ({ codes, picked, expected }) => {
    const t = testServices(NOW);
    const camera = new MemoryCameraRepository('granted', codes);
    camera.pickImage = async () => picked;
    t.repos.camera = camera;
    const { services } = t;
    expect(await services.payments.scanImage()).toEqual(expected);
  });

  it.each<{ case: string; state: PermissionState }>([
    { case: 'granted', state: 'granted' },
    { case: 'denied', state: 'denied' },
    { case: 'undetermined', state: 'undetermined' },
  ])('camera permission passes through: $case', async ({ state }) => {
    const t = testServices(NOW);
    t.repos.camera = new MemoryCameraRepository(state);
    const { services } = t;
    expect(await services.payments.cameraPermission()).toBe(state);
    expect(await services.payments.requestCameraPermission()).toBe(state);
  });
});

describe('PaymentService.openApp', () => {
  it.each([{ case: 'opens', opens: true }, { case: 'is not installed', opens: false }])('the app $case', async ({ opens }) => {
    const { services, repos } = testServices();
    const asked: string[] = [];
    repos.upiApps.open = async (app) => {
      asked.push(app);
      return opens;
    };
    expect([await services.payments.openApp('paytm'), asked]).toEqual([opens, ['paytm']]);
  });
});
