import type { Entry } from '@/types/ledger';
import type { InboxSms, ParsedDebitSms } from '@/types/payments';
import { sampleSms } from '@/repositories/sms-inbox/samples';
import { testServices } from '@/testing/services';
import type { ReadSignal } from '@/types/signals';

import { fixedClock } from './clock';
import { checkScore, shareText, spendingBubbles, spendingPicture, SpendingService, type CheckScore } from './spending';
import type { SpendingSource } from './spending-sources';

const paid = (rupees: number, payeeName: string | null, over: Partial<ParsedDebitSms> = {}): ParsedDebitSms => ({ amount: rupees * 100, payeeName, payeeUpiId: null, upiRef: null, ...over });
const shops = (debits: ParsedDebitSms[]) => spendingPicture(debits).shops.map((s) => [s.label, s.tag, s.amount / 100, s.payments]);

// SPEC.md section 7, F1, the real number: 30 days of payments, one line per shop.
describe('spendingPicture', () => {
  it.each<{ case: string; debits: ParsedDebitSms[]; expected: unknown[] }>([
    { case: 'no payments', debits: [], expected: [] },
    { case: 'one shop paid twice, in any letter case, is one line', debits: [paid(100, 'Swiggy'), paid(250, 'SWIGGY')], expected: [['Swiggy', 'food', 350, 2]] },
    { case: 'the most money first', debits: [paid(100, 'Swiggy'), paid(900, 'Rahul Sharma')], expected: [['Rahul Sharma', null, 900, 1], ['Swiggy', 'food', 100, 1]] },
    { case: 'no name: the UPI ID', debits: [paid(40, null, { payeeUpiId: 'q123@ybl' })], expected: [['q123@ybl', null, 40, 1]] },
    { case: 'neither name nor UPI ID', debits: [paid(40, null), paid(60, ' ')], expected: [['No name in the SMS', null, 100, 2]] },
    { case: 'two SMS for one payment count once', debits: [paid(100, 'Swiggy', { upiRef: '6123' }), paid(100, 'Swiggy', { upiRef: '6123' })], expected: [['Swiggy', 'food', 100, 1]] },
    { case: 'the UPI ID names the shop', debits: [paid(80, 'Payment', { payeeUpiId: 'uber.rides@icici' })], expected: [['Payment', 'travel', 80, 1]] },
  ])('$case', ({ debits, expected }) => {
    expect(shops(debits)).toEqual(expected);
  });
});

const PEOPLE = (rupees: number) => paid(rupees, 'Rahul Sharma');
const THREE = [paid(300, 'Swiggy'), paid(200, 'Uber'), paid(100, 'Airtel')];

// Categories only when at least 60% of the money and three categories are recognised.
describe('spendingBubbles', () => {
  it.each<{ case: string; debits: ParsedDebitSms[]; by: 'category' | 'shop'; bubbles: [string, number][] }>([
    { case: 'nothing', debits: [], by: 'shop', bubbles: [] },
    { case: 'all recognised: no Everything else', debits: THREE, by: 'category', bubbles: [['Food', 300], ['Transport', 200], ['Bills', 100]] },
    { case: 'exactly 60% recognised', debits: [...THREE, PEOPLE(400)], by: 'category', bubbles: [['Food', 300], ['Transport', 200], ['Bills', 100], ['Everything else', 400]] },
    { case: 'just under 60%', debits: [...THREE, PEOPLE(401)], by: 'shop', bubbles: [['Rahul Sharma', 401], ['Swiggy', 300], ['Uber', 200], ['Airtel', 100]] },
    { case: 'two categories are too few', debits: THREE.slice(0, 2), by: 'shop', bubbles: [['Swiggy', 300], ['Uber', 200]] },
    { case: 'a guessed category counts', debits: [paid(300, 'Sharma Tea Stall'), ...THREE.slice(1)], by: 'category', bubbles: [['Food', 300], ['Transport', 200], ['Bills', 100]] },
    {
      case: 'more than five shops: the rest is Everything else, last',
      debits: ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name) => paid(500, `Shop ${name}`)),
      by: 'shop',
      bubbles: [['Shop A', 500], ['Shop B', 500], ['Shop C', 500], ['Shop D', 500], ['Shop E', 500], ['Everything else', 1000]],
    },
  ])('$case', ({ debits, by, bubbles }) => {
    const picture = spendingPicture(debits);
    const result = spendingBubbles(picture);
    expect({ by: result.by, bubbles: result.bubbles.map((b) => [b.label, b.amount / 100]) }).toEqual({ by, bubbles });
    expect(result.bubbles.reduce((total, b) => total + b.amount, 0)).toBe(picture.amount);
  });

  // The screen opens a bubble by its key, so a payee must never share one with "Everything else".
  it.each(['rest', 'REST', 'Everything else'])('a top shop called "%s" keeps its own key', (name) => {
    const { bubbles } = spendingBubbles(spendingPicture([paid(900, name), ...['A', 'B', 'C', 'D', 'E'].map((n) => paid(500, `Shop ${n}`))]));
    expect(bubbles.map((b) => b.label)).toEqual([name, 'Shop A', 'Shop B', 'Shop C', 'Shop D', 'Everything else']);
    expect(new Set(bubbles.map((b) => b.key)).size).toBe(bubbles.length);
  });
});

// SPEC.md section 8, Category check: four numbers, counted in payments.
describe('checkScore', () => {
  const picture = spendingPicture([paid(100, 'Swiggy'), paid(100, 'Swiggy'), paid(300, 'Uber'), paid(200, 'Sharma Tea Stall'), PEOPLE(400)]);
  it.each<{ case: string; wrong: string[]; expected: Partial<CheckScore> }>([
    { case: 'nothing marked wrong', wrong: [], expected: { sure: { part: 3, whole: 3 }, likely: { part: 1, whole: 1 }, payments: { part: 4, whole: 5 }, money: { part: 70000, whole: 110000 } } },
    { case: 'a wrong shop counts all its payments', wrong: ['swiggy'], expected: { sure: { part: 1, whole: 3 }, likely: { part: 1, whole: 1 } } },
    { case: 'a wrong guess', wrong: ['sharma tea stall'], expected: { sure: { part: 3, whole: 3 }, likely: { part: 0, whole: 1 } } },
    { case: 'marking does not change how much is recognised', wrong: ['swiggy', 'uber'], expected: { payments: { part: 4, whole: 5 } } },
  ])('$case', ({ wrong, expected }) => {
    expect(checkScore(picture, new Set(wrong))).toMatchObject(expected);
  });
});

describe('shareText', () => {
  it.each([
    { case: 'nothing to divide', part: 0, whole: 0, expected: 'None yet' },
    { case: 'none', part: 0, whole: 4, expected: '0%' },
    { case: 'rounds down, never up to 100%', part: 999, whole: 1000, expected: '99%' },
    { case: 'an exact percent is not lost to rounding', part: 29, whole: 100, expected: '29%' },
    { case: 'all', part: 4, whole: 4, expected: '100%' },
  ])('$case', ({ part, whole, expected }) => {
    expect(shareText({ part, whole })).toBe(expected);
  });
});

const NOW = '2026-12-20T05:00:00.000Z';
const sms = (id: string, receivedAt: string, to: string): InboxSms => ({ id, sender: 'AX-HDFCBK', receivedAt, body: `Sent Rs.100.00\nFrom HDFC Bank A/C *1234\nTo ${to}\nRef 6${id.padStart(11, '0')}\nNot You? SMS BLOCK UPI to 7308080808` });
const entry = (id: string, over: Partial<Entry> = {}): Entry => ({
  id, walletId: 'food', kind: 'debit', status: 'confirmed', amount: 100, periodKey: '2026-12', occurredAt: '2026-12-10T05:00:00.000Z', resolvedAt: null,
  source: 'qr', verification: null, merchantUpiId: null, merchantName: null, merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false, ...over,
});

describe('SpendingService', () => {
  /** `simulate: undefined` makes the fake inbox act as the Android reader. */
  function setup(opts: { android?: boolean; permission?: 'granted' | 'denied'; smsEnabled?: boolean } = {}) {
    const { repos, services } = testServices(NOW);
    const inbox = repos.smsInbox;
    for (const m of [sms('1', '2026-11-20T04:59:59.999Z', 'Too Old'), sms('2', '2026-11-20T05:00:00.000Z', 'Uber'), sms('3', NOW, 'Swiggy')]) inbox.simulate(m);
    inbox.simulate({ id: '4', sender: 'AX-HDFCBK', receivedAt: NOW, body: 'Your OTP is 123456' });
    Object.assign(inbox, { sampleMonth: () => [] });
    if (opts.android) Object.assign(inbox, { simulate: undefined, permission: async () => opts.permission ?? 'granted' });
    return { repos, services, smsEnabled: opts.smsEnabled ?? true };
  }

  it.each<{ case: string; opts: Parameters<typeof setup>[0]; expected: string[] | 'off' }>([
    { case: 'fake reader: exactly 30 days back, debits only', opts: {}, expected: ['Swiggy', 'Uber'] },
    { case: 'Android, on and allowed', opts: { android: true }, expected: ['Swiggy', 'Uber'] },
    { case: 'Android, permission denied', opts: { android: true, permission: 'denied' }, expected: 'off' },
    { case: 'Android, Read bank SMS off', opts: { android: true, smsEnabled: false }, expected: 'off' },
  ])('$case', async ({ opts, expected }) => {
    const { services, smsEnabled } = setup(opts);
    await services.settings.set('smsEnabled', smsEnabled);
    if (!opts?.android) await services.spending.sources[0].turnOn();
    const read = await services.spending.lastMonth();
    expect(read.status === 'off' ? 'off' : read.picture.shops.map((s) => s.label)).toEqual(expected);
  });

  it('reads the sample month of a development build, which no scan sees', async () => {
    const { repos, services } = setup();
    Object.assign(repos.smsInbox, { sampleMonth: sampleSms });
    await services.spending.sources[0].turnOn();
    const read = await services.spending.lastMonth();
    expect(read.status === 'ready' && spendingBubbles(read.picture).by).toBe('category');
    await expect(repos.smsInbox.readSince('2026-01-01T00:00:00.000Z')).resolves.toHaveLength(4);
  });

  it('saves nothing', async () => {
    const { repos, services } = setup();
    await services.spending.sources[0].turnOn();
    await services.spending.check();
    await expect(repos.paymentSignals.listByStatus('unassigned')).resolves.toEqual([]);
    await expect(repos.entries.totals()).resolves.toEqual([]);
  });

  it('counts scanned payments whose QR said what the shop is', async () => {
    const { repos, services } = setup();
    for (const e of [entry('a', { merchantMcc: '5812' }), entry('b', { merchantMcc: '0000' }), entry('c'), entry('d', { merchantMcc: '5812', status: 'cancelled' }), entry('e', { merchantMcc: '5812', source: 'manual' }), entry('f', { merchantMcc: '5812', occurredAt: '2026-11-01T05:00:00.000Z' })]) {
      await repos.entries.insert(e, NOW);
    }
    await services.spending.sources[0].turnOn();
    const seen: number[] = [];
    await expect(services.spending.check({ onUpdate: (check) => check.status === 'ready' && seen.push(check.codes.whole) })).resolves.toMatchObject({ codes: { part: 1, whole: 3 } });
    // The shops so far come with the same count.
    expect(new Set(seen)).toEqual(new Set([3]));
  });

  // SPEC.md section 8, Category check: it says when some messages were not read.
  it.each([{ complete: true }, { complete: false }])('Category check passes on complete: $complete', async ({ complete }) => {
    const { repos } = testServices(NOW);
    const source: SpendingSource = { id: 'email', state: async () => 'ready', turnOn: async () => 'ready', readPast: async () => ({ complete }) };
    await expect(new SpendingService(repos, { clock: fixedClock(NOW) }, [source]).check()).resolves.toMatchObject({ complete });
  });

  // SPEC.md section 7, F1: a slow source shows as it grows.
  describe('several sources', () => {
    const debit = (id: string, source: 'sms' | 'email', rupees: number, payeeName: string, over: Partial<ReadSignal> = {}): ReadSignal => ({
      id, source, app: null, sender: 'HDFC Bank', receivedAt: NOW, amount: rupees * 100, payeeName, payeeUpiId: null, upiRef: id.slice(1), bankId: 'hdfc', accountLast4: '1', mailboxId: null, messageId: null, ...over,
    });
    type Fake = { id: 'sms' | 'email'; state?: 'off' | 'unavailable'; batches?: ReadSignal[][]; complete?: boolean; error?: string };
    const fake = ({ id, state, batches = [], complete = true, error }: Fake): SpendingSource => ({
      id,
      state: async () => state ?? 'ready',
      turnOn: async () => 'ready',
      readPast: async (_window, onBatch) => {
        for (const b of batches) {
          await Promise.resolve();
          onBatch(b);
        }
        if (error) throw new Error(error);
        return { complete };
      },
    });
    const SLOW: ReadSignal[][] = [[debit('e1', 'email', 100, 'Swiggy')], [debit('e2', 'email', 200, 'Uber')], [debit('e3', 'email', 300, 'Amazon')]];
    const run = async (sources: Fake[]) => {
      const { repos } = testServices(NOW);
      const service = new SpendingService(repos, { clock: fixedClock(NOW) }, sources.map(fake));
      const updates: number[] = [];
      const read = await service.lastMonth({ onUpdate: (r) => updates.push(r.status === 'ready' ? r.picture.amount / 100 : -1) });
      return { read, updates };
    };

    it('three batches from a slow source', async () => {
      const { read, updates } = await run([{ id: 'email', batches: SLOW }]);
      expect(updates).toEqual([100, 300, 600]);
      expect(read).toMatchObject({ status: 'ready', complete: true, sources: ['email'], picture: { payments: 3, amount: 600_00 } });
    });

    // An empty picture would read as "No UPI payments found" while Gmail is still going.
    it('a source with no payments sends no update', async () => {
      const { read, updates } = await run([{ id: 'sms', batches: [[]] }, { id: 'email', batches: SLOW }]);
      expect(updates).toEqual([100, 300, 600]);
      expect(read).toMatchObject({ complete: true, picture: { payments: 3 } });
    });

    it.each<{ case: string; sources: Fake[]; expected: object }>([
      { case: 'every source off', sources: [{ id: 'sms', state: 'off' }, { id: 'email', state: 'unavailable' }], expected: { status: 'off' } },
      { case: 'a source that is off is not read', sources: [{ id: 'sms', state: 'off', batches: [[debit('s9', 'sms', 5, 'X')]] }, { id: 'email', batches: SLOW }], expected: { sources: ['email'], picture: { payments: 3 } } },
      { case: 'the same payment from both counts once', sources: [{ id: 'sms', batches: [[debit('s1', 'sms', 100, 'Swiggy')]] }, { id: 'email', batches: SLOW }], expected: { complete: true, picture: { payments: 3, amount: 600_00 } } },
      { case: 'one stopped early', sources: [{ id: 'sms', batches: [[]] }, { id: 'email', batches: SLOW, complete: false }], expected: { complete: false, failed: [], picture: { payments: 3 } } },
      { case: 'one failed after a batch: what was found stays', sources: [{ id: 'sms', batches: [[debit('s8', 'sms', 50, 'Tea')]] }, { id: 'email', batches: [SLOW[0]], error: 'No network' }], expected: { complete: false, failed: ['email'], picture: { payments: 2 } } },
    ])('$case', async ({ sources, expected }) => {
      expect((await run(sources)).read).toMatchObject(expected);
    });

    it('throws when every source failed', async () => {
      await expect(run([{ id: 'email', error: 'No network' }])).rejects.toThrow('No network');
    });
  });
});
