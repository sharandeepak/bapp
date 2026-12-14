import { MemoryCameraRepository } from '@/repositories/camera/memory';
import { MemoryUpiAppsRepository } from '@/repositories/upi-apps/memory';
import { testServices } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { Entry, Wallet } from '@/types/ledger';
import type { MerchantMemory, ParsedQr } from '@/types/payments';
import type { UpiAppId } from '@/types/settings';

import type { AppEvent } from './events';
import { canPrefill, prefillFillsAmount, quotePayment, type HandOffResult, type PaymentQuote, type ScanResult, type StartPaymentInput, type StartPaymentResult } from './payment-service';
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
/** Where the memory QR image repository "writes" the PNG for `text`. */
const qrUri = (text: string) => `memory://qr/${encodeURIComponent(text)}.png`;

// SPEC.md section 4, step 3: what's left after this payment
describe('quotePayment', () => {
  it.each<{ case: string; available: number; amount: number | null; expected: PaymentQuote }>([
    { case: 'enough balance', available: 100000, amount: 20000, expected: { leftAfter: 80000, shortfall: 0, isEnough: true } },
    { case: 'exactly the balance', available: 20000, amount: 20000, expected: { leftAfter: 0, shortfall: 0, isEnough: true } },
    { case: 'one paisa short', available: 20000, amount: 20001, expected: { leftAfter: -1, shortfall: 1, isEnough: false } },
    { case: 'F2: Food ₹40 left, paying ₹200 is ₹160 short', available: 4000, amount: 20000, expected: { leftAfter: -16000, shortfall: 16000, isEnough: false } },
    { case: 'wallet already negative', available: -500, amount: 100, expected: { leftAfter: -600, shortfall: 600, isEnough: false } },
    { case: 'no amount typed yet', available: 5000, amount: null, expected: { leftAfter: 5000, shortfall: 0, isEnough: true } },
    { case: 'zero amount', available: 5000, amount: 0, expected: { leftAfter: 5000, shortfall: 0, isEnough: true } },
  ])('$case', ({ available, amount, expected }) => {
    expect(quotePayment(available, amount)).toEqual(expected);
  });
});

// SPEC.md section 4, step 3 and section 6: wallet chips, suggestion and UPI apps for the Pay screen
describe('PaymentService.prepare', () => {
  it.each<{
    case: string;
    qr: ParsedQr;
    memory: MerchantMemory | null;
    apps: UpiAppId[];
    preferred: UpiAppId | null;
    canShare?: boolean;
    expected: { chips: [string, number][]; suggestion: unknown; apps: UpiAppId[]; app: UpiAppId | null; canShare?: boolean };
  }>([
    {
      case: 'code suggests Food, archived wallets are hidden, chips carry balances',
      qr: TEA,
      memory: null,
      apps: ['gpay', 'phonepe'],
      preferred: 'gpay',
      expected: { chips: [['food', 100000], ['fun', 50000], ['other', 0]], suggestion: { walletId: 'food', reason: 'category' }, apps: ['gpay', 'phonepe'], app: 'gpay' },
    },
    {
      case: 'memory is read case-insensitively and wins',
      qr: TEA,
      memory: { upiId: 'tea@okaxis', walletId: 'fun', lastName: 'Tea' },
      apps: ['phonepe'],
      preferred: null,
      expected: { chips: [['food', 100000], ['fun', 50000], ['other', 0]], suggestion: { walletId: 'fun', reason: 'memory' }, apps: ['phonepe'], app: 'phonepe' },
    },
    {
      case: 'memory on an archived wallet is skipped',
      qr: TEA,
      memory: { upiId: 'tea@okaxis', walletId: 'old', lastName: 'Tea' },
      apps: [],
      preferred: null,
      expected: { chips: [['food', 100000], ['fun', 50000], ['other', 0]], suggestion: { walletId: 'food', reason: 'category' }, apps: [], app: null },
    },
    {
      case: 'personal code falls to Other',
      qr: LOCKED,
      memory: null,
      apps: ['bhim'],
      preferred: 'bhim',
      expected: { chips: [['food', 100000], ['fun', 50000], ['other', 0]], suggestion: { walletId: 'other', reason: 'other' }, apps: ['bhim'], app: 'bhim' },
    },
    {
      case: 'no share sheet (web) hides Share QR instead',
      qr: TEA,
      memory: null,
      apps: ['gpay'],
      preferred: 'gpay',
      canShare: false,
      expected: { chips: [['food', 100000], ['fun', 50000], ['other', 0]], suggestion: { walletId: 'food', reason: 'category' }, apps: ['gpay'], app: 'gpay', canShare: false },
    },
  ])('$case', async ({ qr, memory, apps, preferred, canShare = true, expected }) => {
    const { services, repos } = await setup();
    repos.sharer.isAvailable = async () => canShare;
    if (memory) await repos.merchants.upsert(memory, NOW);
    await services.settings.set('upiApps', apps);
    await services.settings.set('preferredUpiApp', preferred);

    const setupResult = await services.payments.prepare(qr);
    expect(setupResult.wallets.map((w) => [w.id, w.available])).toEqual(expected.chips);
    expect(setupResult.suggestion).toEqual(expected.suggestion);
    expect(setupResult.apps).toEqual(expected.apps);
    expect(setupResult.app).toEqual(expected.app);
    expect(setupResult.canShare).toBe(expected.canShare ?? true);
  });

  it('a pending hold lowers the chip balance', async () => {
    const { services } = await setup();
    await services.payments.startPayment({ qr: TEA, walletId: 'food', amount: 30000, note: null, remember: false });
    const { wallets } = await services.payments.prepare(TEA);
    expect(wallets.find((w) => w.id === 'food')?.available).toBe(70000);
  });
});

type StartCase = {
  case: string;
  input: Partial<StartPaymentInput>;
  expected: StartPaymentResult | { throws: string };
  entries: Partial<Entry>[];
  memory: MerchantMemory | null;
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

// SPEC.md section 4 step 4, F2 (not-enough sheet), A5 (remember pick), A6 (pay anyway), design/README.md (Remember checkbox)
describe('PaymentService.startPayment', () => {
  it.each<StartCase>([
    {
      case: 'enough balance holds a pending debit and remembers the pick',
      input: {},
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [HOLD],
      memory: { upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea Stall' },
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'remember unchecked skips the merchant memory write',
      input: { remember: false },
      expected: { status: 'held', entryId: 'id-1', memorySaved: false },
      entries: [HOLD],
      memory: null,
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'note is saved trimmed',
      input: { note: '  chai for team  ' },
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [{ ...HOLD, note: 'chai for team' }],
      memory: { upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea Stall' },
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'blank note is null',
      input: { note: '   ' },
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [{ ...HOLD, note: null }],
      memory: { upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea Stall' },
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'exactly the balance is enough',
      input: { amount: 100000 },
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [{ ...HOLD, amount: 100000 }],
      memory: { upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea Stall' },
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'one paisa over the balance returns not-enough and writes nothing',
      input: { amount: 100001 },
      expected: { status: 'not-enough', walletName: 'Food', available: 100000, shortfall: 1 },
      entries: [],
      memory: null,
      events: [],
    },
    {
      case: 'bug 2: balance -₹1, paying ₹5 is ₹6 short, as Add expense says',
      input: { amount: 500 },
      entries: [],
      spent: 100100,
      expected: { status: 'not-enough', walletName: 'Food', available: -100, shortfall: 600 },
      memory: null,
      events: [],
    },
    {
      case: 'Other with no monthly amount never asks and is not an overspend',
      input: { walletId: 'other', amount: 16000 },
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [{ ...HOLD, walletId: 'other', amount: 16000, overspend: false }],
      memory: { upiId: 'tea@okaxis', walletId: 'other', lastName: 'Tea Stall' },
      events: [{ type: 'entries-changed', walletIds: ['other'] }],
    },
    {
      case: 'Other with pay anyway is still not an overspend',
      input: { walletId: 'other', amount: 16000, payAnyway: true },
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [{ ...HOLD, walletId: 'other', amount: 16000, overspend: false }],
      memory: { upiId: 'tea@okaxis', walletId: 'other', lastName: 'Tea Stall' },
      events: [{ type: 'entries-changed', walletIds: ['other'] }],
    },
    {
      case: 'pay anyway holds with overspend',
      input: { walletId: 'fun', amount: 66000, payAnyway: true },
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [{ ...HOLD, walletId: 'fun', amount: 66000, overspend: true }],
      memory: { upiId: 'tea@okaxis', walletId: 'fun', lastName: 'Tea Stall' },
      events: [{ type: 'entries-changed', walletIds: ['fun'] }],
    },
    {
      case: 'pay anyway with enough balance is not an overspend',
      input: { payAnyway: true },
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [HOLD],
      memory: { upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea Stall' },
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'locked amount is paid as set by the shop',
      input: { qr: LOCKED, walletId: 'food', amount: 15000 },
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [{ ...HOLD, amount: 15000, merchantUpiId: 'shop@ybl', merchantName: 'Shop', merchantMcc: '0000' }],
      memory: { upiId: 'shop@ybl', walletId: 'food', lastName: 'Shop' },
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'QR without a name remembers the UPI ID as the name',
      input: { qr: parsed('upi://pay?pa=Anon@ybl') },
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [{ ...HOLD, merchantUpiId: 'Anon@ybl', merchantName: null, merchantMcc: null }],
      memory: { upiId: 'anon@ybl', walletId: 'food', lastName: 'Anon@ybl' },
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    {
      case: 'exactly the UPI limit is allowed',
      input: { amount: 10_000_000, payAnyway: true },
      expected: { status: 'held', entryId: 'id-1', memorySaved: true },
      entries: [{ ...HOLD, amount: 10_000_000, overspend: true }],
      memory: { upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea Stall' },
      events: [{ type: 'entries-changed', walletIds: ['food'] }],
    },
    { case: 'a changed locked amount is refused', input: { qr: LOCKED, amount: 15001 }, expected: { throws: 'The shop set this amount' }, entries: [], memory: null, events: [] },
    { case: 'zero amount is refused', input: { amount: 0 }, expected: { throws: 'Enter an amount' }, entries: [], memory: null, events: [] },
    { case: 'negative amount is refused', input: { amount: -100 }, expected: { throws: 'Enter an amount' }, entries: [], memory: null, events: [] },
    { case: 'fraction of a paisa is refused', input: { amount: 10.5 }, expected: { throws: 'Enter an amount' }, entries: [], memory: null, events: [] },
    { case: 'above the UPI limit is refused', input: { amount: 10_000_001, payAnyway: true }, expected: { throws: 'Amount above UPI limit' }, entries: [], memory: null, events: [] },
    { case: 'archived wallet is refused', input: { walletId: 'old' }, expected: { throws: 'Pick a wallet' }, entries: [], memory: null, events: [] },
    { case: 'unknown wallet is refused', input: { walletId: 'nope' }, expected: { throws: 'Pick a wallet' }, entries: [], memory: null, events: [] },
  ])('$case', async ({ input, expected, entries, memory, events, spent }) => {
    const t = await setup();
    if (spent) await t.repos.entries.insert({ ...credit('food', spent), id: 'spent', kind: 'debit', source: 'manual', verification: 'manual' }, NOW);
    const full: StartPaymentInput = { qr: TEA, walletId: 'food', amount: 20000, note: null, remember: true, ...input };
    const run = t.services.payments.startPayment(full);

    if ('throws' in expected) await expect(run).rejects.toThrow(expected.throws);
    else await expect(run).resolves.toEqual(expected);

    const holds = (await t.repos.entries.listPending()).map((e) => ({ ...e }));
    expect(holds).toEqual(entries.map((e) => expect.objectContaining(e)));
    expect(await t.repos.merchants.get(full.qr.payeeUpiId)).toEqual(memory);
    expect(t.events).toEqual(events);
  });

  it('a merchant memory failure keeps the hold', async () => {
    const t = await setup();
    t.repos.merchants.upsert = () => Promise.reject(new Error('disk full'));
    await expect(t.services.payments.startPayment({ qr: TEA, walletId: 'food', amount: 20000, note: null, remember: true })).resolves.toEqual({
      status: 'held',
      entryId: 'id-1',
      memorySaved: false,
    });
    expect(await t.repos.entries.listPending()).toEqual([expect.objectContaining(HOLD)]);
    expect(t.events).toEqual([{ type: 'entries-changed', walletIds: ['food'] }]);
  });

  it('a hold write failure throws and remembers nothing', async () => {
    const t = await setup();
    t.repos.entries.insert = () => Promise.reject(new Error('disk full'));
    await expect(t.services.payments.startPayment({ qr: TEA, walletId: 'food', amount: 20000, note: null, remember: true })).rejects.toThrow('disk full');
    expect(await t.repos.merchants.get('tea@okaxis')).toBeNull();
    expect(t.events).toEqual([]);
  });
});

// SPEC.md section 4 step 4.4 and section 10: open the UPI app, or tell the person to open it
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

// SPEC.md section 4, "Prefilled": open the UPI app with the payee and amount filled in, else fall back to scanning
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

// SPEC.md section 4: the opening overlay says "with ₹200 filled in" only when the hand-off carries the amount
describe('prefillFillsAmount', () => {
  it.each<{ case: string; app: UpiAppId | null; qr: ParsedQr; amount: number; expected: boolean }>([
    { case: 'CRED link sets am', app: 'cred', qr: TEA, amount: 20000, expected: true },
    { case: 'BHIM link sets am', app: 'bhim', qr: TEA, amount: 20000, expected: true },
    { case: 'GPay image draws am into a plain QR', app: 'gpay', qr: TEA, amount: 20000, expected: true },
    { case: 'GPay image keeps a shop-set amount', app: 'gpay', qr: LOCKED, amount: 15000, expected: true },
    { case: 'GPay gets a signed QR with no amount unchanged: you type it there', app: 'gpay', qr: SIGNED, amount: 20000, expected: false },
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

// SPEC.md section 4: "Share QR instead" shares the scanned string as an image
describe('PaymentService.shareQr', () => {
  it.each<{ case: string; available: boolean; expected: { shared: boolean }; shared: { uri: string; mimeType: string }[] }>([
    { case: 'renders the raw string and shares a PNG', available: true, expected: { shared: true }, shared: [{ uri: `memory://qr/${encodeURIComponent(LOCKED.raw)}.png`, mimeType: 'image/png' }] },
    { case: 'no share sheet shares nothing', available: false, expected: { shared: false }, shared: [] },
  ])('$case', async ({ available, expected, shared }) => {
    const t = testServices(NOW);
    t.repos.sharer.isAvailable = async () => available;
    expect(await t.services.payments.shareQr(LOCKED)).toEqual(expected);
    expect(t.repos.sharer.shared).toEqual(shared);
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

  // The Pay route re-parses `qr.raw`, then Prefilled and Share use it, so a typed UPI ID must survive both.
  // CRED takes a payment link; GPay gets an image instead (see openUpiApp above).
  it.each<{ case: string; text: string; query: string; shareUri: string }>([
    { case: 'typed UPI ID', text: ' tea@okaxis ', query: 'pa=tea@okaxis&am=200.00&cu=INR', shareUri: `memory://qr/${encodeURIComponent('upi://pay?pa=tea@okaxis')}.png` },
    { case: 'pasted link', text: GOOD, query: 'pa=tea@okaxis&pn=Tea&am=200.00&cu=INR', shareUri: `memory://qr/${encodeURIComponent(GOOD)}.png` },
  ])('scanLink hands off: $case', async ({ text, query, shareUri }) => {
    const t = testServices(NOW);
    const upi = new MemoryUpiAppsRepository(['cred']);
    t.repos.upiApps = upi;
    const scan = t.services.payments.scanLink(text);
    if (scan.status !== 'parsed') throw new Error(scan.status);
    expect(t.services.payments.scanText(scan.qr.raw)).toEqual(scan);
    expect(await t.services.payments.openUpiApp('cred', { qr: scan.qr, amount: 20000, note: '' })).toEqual({ opened: true, app: 'cred', prefilled: true });
    expect(upi.prefilled).toEqual([{ app: 'cred', query }]);
    expect(await t.services.payments.shareQr(scan.qr)).toEqual({ shared: true });
    expect(t.repos.sharer.shared.map((s) => s.uri)).toEqual([shareUri]);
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
