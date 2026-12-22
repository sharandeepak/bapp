import { entry } from '@/repositories/entries/contract';
import { wallet } from '@/repositories/wallets/contract';
import { testServices } from '@/testing/services';
import type { Entry, Wallet } from '@/types/ledger';

import { entryActions, entryTags, LedgerError, rangeBounds, signedAmount, type AddExpenseInput, type DateRange, type EntryActions, type EntryFilter } from './ledger-service';

// npm test runs in Asia/Kolkata, so local midnight is 18:30 UTC the day before.
const NOW = '2026-12-20T04:30:00.000Z'; // 20 Dec, 10:00 local
const OCT_START = '2026-09-30T18:30:00.000Z';
const NOV_START = '2026-10-31T18:30:00.000Z';
const DEC_START = '2026-11-30T18:30:00.000Z';
const NOV_END = '2026-11-30T18:29:59.999Z';
const DEC_END = '2026-12-31T18:29:59.999Z';

// SPEC.md F4: date range filter.
describe('rangeBounds', () => {
  it.each<{ case: string; range: DateRange; expected: { from: string; to: string } | string }>([
    { case: 'this month', range: { preset: 'this-month' }, expected: { from: DEC_START, to: DEC_END } },
    { case: 'last month', range: { preset: 'last-month' }, expected: { from: NOV_START, to: NOV_END } },
    { case: 'last 3 months is this month and the two before', range: { preset: 'last-3-months' }, expected: { from: OCT_START, to: DEC_END } },
    { case: 'custom range covers whole local days', range: { preset: 'custom', from: '2026-11-01', to: '2026-11-15' }, expected: { from: NOV_START, to: '2026-11-15T18:29:59.999Z' } },
    { case: 'custom single day', range: { preset: 'custom', from: '2026-12-05', to: '2026-12-05' }, expected: { from: '2026-12-04T18:30:00.000Z', to: '2026-12-05T18:29:59.999Z' } },
    { case: 'custom start after end', range: { preset: 'custom', from: '2026-12-06', to: '2026-12-05' }, expected: 'The start date is after the end date.' },
    { case: 'custom with a bad day', range: { preset: 'custom', from: '2026-02-30', to: '2026-03-01' }, expected: 'Pick a valid date range.' },
  ])('$case', ({ range, expected }) => {
    if (typeof expected === 'string') expect(() => rangeBounds(range, NOW)).toThrow(new LedgerError('invalid', expected));
    else expect(rangeBounds(range, NOW)).toEqual(expected);
  });

  it('January: last month is December of the year before', () => {
    expect(rangeBounds({ preset: 'last-month' }, '2027-01-10T04:30:00.000Z')).toEqual({ from: DEC_START, to: DEC_END });
  });
});

// SPEC.md F4: signed amount and row tags.
describe('signedAmount', () => {
  it.each<{ case: string; e: Partial<Entry>; expected: number }>([
    { case: 'credit is positive', e: { kind: 'credit', amount: 100000 }, expected: 100000 },
    { case: 'debit is negative', e: { kind: 'debit', amount: 20000 }, expected: -20000 },
    { case: 'expire is negative', e: { kind: 'expire', amount: 5000 }, expected: -5000 },
    { case: 'adjust keeps its sign', e: { kind: 'adjust', amount: -300 }, expected: -300 },
  ])('$case', ({ e, expected }) => {
    expect(signedAmount(entry('x', e))).toBe(expected);
  });
});

describe('entryTags', () => {
  it.each<{ case: string; e: Partial<Entry>; expected: string[] }>([
    { case: 'pending', e: { status: 'pending', verification: null, source: 'qr' }, expected: ['pending'] },
    { case: 'confirmed by SMS', e: { verification: 'sms', source: 'qr' }, expected: ['verified'] },
    { case: 'confirmed by a bank email', e: { verification: 'email', source: 'qr' }, expected: ['verified'] },
    { case: 'added from a bank email', e: { verification: 'email', source: 'email' }, expected: ['verified'] },
    { case: 'auto-confirmed is not verified', e: { verification: 'auto', source: 'qr' }, expected: ['not-verified'] },
    { case: 'manual has no verification tag', e: { verification: 'manual' }, expected: [] },
    { case: 'cancelled drops the other tags', e: { status: 'cancelled', verification: 'sms', overspend: true }, expected: ['cancelled'] },
    { case: 'overspend', e: { verification: 'manual', overspend: true }, expected: ['overspend'] },
    { case: 'pending overspend', e: { status: 'pending', verification: null, overspend: true }, expected: ['pending', 'overspend'] },
    { case: 'credit has none', e: { kind: 'credit', source: 'cycle', verification: null }, expected: [] },
  ])('$case', ({ e, expected }) => {
    expect(entryTags(entry('x', e))).toEqual(expected);
  });
});

// SPEC.md F5: which actions an entry offers.
describe('entryActions', () => {
  it.each<{ case: string; e: Partial<Entry>; expected: EntryActions }>([
    { case: 'pending payment can be cancelled or marked paid', e: { status: 'pending', source: 'qr', verification: null }, expected: { canCancel: true, canMarkPaid: true, canRefund: false, canMove: false, canDelete: false } },
    { case: 'confirmed payment can be moved or refunded', e: { source: 'qr', verification: 'sms' }, expected: { canCancel: false, canMarkPaid: false, canRefund: true, canMove: true, canDelete: false } },
    { case: 'manual expense can also be deleted', e: { source: 'manual' }, expected: { canCancel: false, canMarkPaid: false, canRefund: true, canMove: true, canDelete: true } },
    { case: 'cancelled manual expense can be deleted or marked paid again', e: { source: 'manual', status: 'cancelled' }, expected: { canCancel: false, canMarkPaid: true, canRefund: false, canMove: false, canDelete: true } },
    { case: 'expected subscription charge can be deleted', e: { source: 'subscription', verification: 'auto' }, expected: { canCancel: false, canMarkPaid: false, canRefund: true, canMove: true, canDelete: true } },
    { case: 'cancelled payment can be marked paid', e: { source: 'qr', status: 'cancelled' }, expected: { canCancel: false, canMarkPaid: true, canRefund: false, canMove: false, canDelete: false } },
    { case: 'cycle credit offers nothing', e: { kind: 'credit', source: 'cycle', verification: null }, expected: { canCancel: false, canMarkPaid: false, canRefund: false, canMove: false, canDelete: false } },
    { case: 'cancelled credit offers nothing', e: { kind: 'credit', source: 'cycle', verification: null, status: 'cancelled' }, expected: { canCancel: false, canMarkPaid: false, canRefund: false, canMove: false, canDelete: false } },
  ])('$case', ({ e, expected }) => {
    expect(entryActions(entry('x', e))).toEqual(expected);
  });
});

const food = wallet('food', { name: 'Food', monthlyAmount: 100000 });
const fun = wallet('fun', { name: 'Fun', monthlyAmount: 50000, sortOrder: 1 });
const old = wallet('old', { name: 'Old', archivedAt: '2026-12-01T00:00:00.000Z', sortOrder: 2 });
const other = wallet('other', { name: 'Other', monthlyAmount: 0, isSystem: true, unusedMoney: 'carry', sortOrder: 3 });
const credit = (id: string, walletId: string, amount: number, over: Partial<Entry> = {}) =>
  entry(id, { walletId, kind: 'credit', source: 'cycle', verification: null, amount, occurredAt: DEC_START, ...over });

async function setup(entries: Entry[] = [], wallets: Wallet[] = [food, fun, old, other]) {
  const { repos, services } = testServices(NOW);
  await repos.wallets.insertMany(wallets, NOW);
  for (const e of entries) await repos.entries.insert(e, NOW);
  const events: unknown[] = [];
  services.events.subscribe((e) => events.push(e));
  return { repos, services, events };
}

const SEED: Entry[] = [
  credit('c-nov', 'food', 100000, { periodKey: '2026-11', occurredAt: NOV_START }),
  credit('c-dec', 'food', 100000),
  credit('c-fun', 'fun', 50000),
  entry('d-nov', { periodKey: '2026-11', occurredAt: '2026-11-20T04:30:00.000Z', amount: 3000 }),
  entry('d1', { occurredAt: '2026-12-05T04:30:00.000Z', amount: 20000 }),
  entry('d2', { occurredAt: '2026-12-06T04:30:00.000Z', amount: 5000, status: 'pending', source: 'qr', verification: null }),
  entry('d3', { occurredAt: '2026-12-07T04:30:00.000Z', amount: 7000, status: 'cancelled' }),
  entry('exp', { kind: 'expire', source: 'cycle', verification: null, amount: 97000, occurredAt: DEC_START }),
  entry('f1', { walletId: 'fun', occurredAt: '2026-12-08T04:30:00.000Z', amount: 1000 }),
];

// SPEC.md section 3 (wallet entries query), F4, design/README.md (Activity tab across wallets).
describe('LedgerService.listEntries', () => {
  it.each<{ case: string; filter: EntryFilter; expected: string[] }>([
    { case: 'this month for one wallet, newest first, cancelled included', filter: { walletId: 'food', direction: 'all', range: { preset: 'this-month' } }, expected: ['d3', 'd2', 'd1', 'exp', 'c-dec'] },
    { case: 'money in', filter: { walletId: 'food', direction: 'in', range: { preset: 'this-month' } }, expected: ['c-dec'] },
    { case: 'money out', filter: { walletId: 'food', direction: 'out', range: { preset: 'this-month' } }, expected: ['d3', 'd2', 'd1', 'exp'] },
    { case: 'last month', filter: { walletId: 'food', direction: 'all', range: { preset: 'last-month' } }, expected: ['d-nov', 'c-nov'] },
    { case: 'last 3 months', filter: { walletId: 'food', direction: 'out', range: { preset: 'last-3-months' } }, expected: ['d3', 'd2', 'd1', 'exp', 'd-nov'] },
    { case: 'custom range', filter: { walletId: 'food', direction: 'all', range: { preset: 'custom', from: '2026-12-05', to: '2026-12-06' } }, expected: ['d2', 'd1'] },
    { case: 'Activity: every wallet', filter: { direction: 'out', range: { preset: 'custom', from: '2026-12-07', to: '2026-12-08' } }, expected: ['f1', 'd3'] },
    { case: 'empty range', filter: { walletId: 'fun', direction: 'in', range: { preset: 'last-month' } }, expected: [] },
  ])('$case', async ({ filter, expected }) => {
    const { services } = await setup(SEED);
    const page = await services.ledger.listEntries(filter);
    expect(page.items.map((e) => e.id)).toEqual(expected);
    expect(page.nextCursor).toBeNull();
  });

  it('rows carry their signed amount and tags', async () => {
    const { services } = await setup(SEED);
    const page = await services.ledger.listEntries({ walletId: 'food', direction: 'all', range: { preset: 'custom', from: '2026-12-06', to: '2026-12-07' } });
    expect(page.items.map(({ id, signedAmount, tags }) => ({ id, signedAmount, tags }))).toEqual([
      { id: 'd3', signedAmount: -7000, tags: ['cancelled'] },
      { id: 'd2', signedAmount: -5000, tags: ['pending'] },
    ]);
  });

  it.each<{ case: string; count: number; pages: number[] }>([
    { case: '50 rows fit one page', count: 50, pages: [50] },
    { case: '51 rows need a second page', count: 51, pages: [50, 1] },
    { case: '120 rows page at 50', count: 120, pages: [50, 50, 20] },
  ])('$case', async ({ count, pages }) => {
    const many = Array.from({ length: count }, (_, i) => entry(`m${String(i).padStart(3, '0')}`, { occurredAt: '2026-12-10T04:30:00.000Z' }));
    const { services } = await setup(many);
    const sizes: number[] = [];
    let cursor: string | null = null;
    do {
      const page = await services.ledger.listEntries({ walletId: 'food', direction: 'all', range: { preset: 'this-month' } }, cursor);
      sizes.push(page.items.length);
      cursor = page.nextCursor;
    } while (cursor);
    expect(sizes).toEqual(pages);
  });
});

describe('LedgerService.flowTotals', () => {
  it.each<{ case: string; filter: EntryFilter; expected: { in: number; out: number } }>([
    { case: 'one wallet this month: cancelled left out, pending counted', filter: { walletId: 'food', direction: 'all', range: { preset: 'this-month' } }, expected: { in: 100000, out: 122000 } },
    { case: 'direction does not narrow the summary', filter: { walletId: 'food', direction: 'in', range: { preset: 'this-month' } }, expected: { in: 100000, out: 122000 } },
    { case: 'every wallet', filter: { direction: 'all', range: { preset: 'this-month' } }, expected: { in: 150000, out: 123000 } },
    { case: 'empty range', filter: { walletId: 'fun', direction: 'all', range: { preset: 'last-month' } }, expected: { in: 0, out: 0 } },
  ])('$case', async ({ filter, expected }) => {
    const { services } = await setup(SEED);
    await expect(services.ledger.flowTotals(filter)).resolves.toEqual(expected);
  });

  it('a signed adjust splits into in and out', async () => {
    const { services } = await setup([
      entry('a1', { kind: 'adjust', amount: 500 }),
      entry('a2', { kind: 'adjust', amount: -300 }),
    ]);
    await expect(services.ledger.flowTotals({ walletId: 'food', direction: 'all', range: { preset: 'this-month' } })).resolves.toEqual({ in: 500, out: 300 });
  });
});

describe('LedgerService.getEntry', () => {
  it('returns the entry row, its wallet and actions', async () => {
    const { services } = await setup(SEED);
    const detail = await services.ledger.getEntry('d2');
    expect(detail.entry).toMatchObject({ id: 'd2', signedAmount: -5000, tags: ['pending'] });
    expect(detail.wallet.id).toBe('food');
    expect(detail.actions).toEqual({ canCancel: true, canMarkPaid: true, canRefund: false, canMove: false, canDelete: false });
  });

  it('unknown id throws not-found', async () => {
    const { services } = await setup(SEED);
    await expect(services.ledger.getEntry('nope')).rejects.toThrow(new LedgerError('not-found', "This entry doesn't exist any more."));
  });
});

// SPEC.md F6 (add expense), A6 (pay anyway), section 12 (no expense dated last month).
describe('LedgerService.addExpense', () => {
  const funded = [credit('c-dec', 'food', 100000), entry('spent', { amount: 60000 })]; // ₹400 left in Food

  it.each<{ case: string; given: Partial<AddExpenseInput>; expected: object }>([
    { case: 'today by default, dated now', given: {}, expected: { status: 'added', occurredAt: NOW, overspend: false } },
    { case: 'earlier day this month is dated local noon', given: { day: '2026-12-02' }, expected: { status: 'added', occurredAt: '2026-12-02T06:30:00.000Z', overspend: false } },
    { case: 'first day of the month is allowed', given: { day: '2026-12-01' }, expected: { status: 'added', occurredAt: '2026-12-01T06:30:00.000Z', overspend: false } },
    { case: 'exactly the balance is enough', given: { amount: 40000 }, expected: { status: 'added', overspend: false } },
    { case: 'one paisa over is not enough', given: { amount: 40001 }, expected: { status: 'not-enough', available: 40000, shortfall: 1, overspendBy: 1 } },
    { case: 'not enough shows the shortfall', given: { amount: 56000 }, expected: { status: 'not-enough', available: 40000, shortfall: 16000, overspendBy: 16000 } },
    { case: 'pay anyway records an overspend', given: { amount: 56000, payAnyway: true }, expected: { status: 'added', overspend: true } },
    { case: '"Other" has no limit and never overspends', given: { walletId: 'other', amount: 99999999 }, expected: { status: 'added', overspend: false } },
    { case: 'note is trimmed', given: { note: '  chai  ' }, expected: { status: 'added', note: 'chai' } },
    { case: 'blank note is saved as none', given: { note: '   ' }, expected: { status: 'added', note: null } },
    { case: '100 characters is the note limit', given: { note: 'x'.repeat(100) }, expected: { status: 'added', note: 'x'.repeat(100) } },
    { case: 'today picked by hand is dated now', given: { day: '2026-12-20' }, expected: { status: 'added', occurredAt: NOW } },
  ])('$case', async ({ given, expected }) => {
    const { services } = await setup(funded);
    const result = await services.ledger.addExpense({ walletId: 'food', amount: 10000, ...given });
    const flat = result.status === 'added' ? { ...result.entry, status: result.status } : result;
    expect(flat).toMatchObject(expected);
  });

  // A6 and F2: the shortfall is the amount minus what is left, the same number Pay shows
  // (architecture review bug 2). "Pay anyway" takes the wallet that far below zero.
  it.each<{ case: string; spent: number; amount: number; expected: object }>([
    { case: 'balance above zero: overspend equals the shortfall', spent: 60000, amount: 56000, expected: { available: 40000, shortfall: 16000, overspendBy: 16000 } },
    { case: 'balance exactly zero: overspend is the amount', spent: 100000, amount: 4000, expected: { available: 0, shortfall: 4000, overspendBy: 4000 } },
    { case: 'already overspent: the shortfall adds the debt', spent: 110000, amount: 4000, expected: { available: -10000, shortfall: 14000, overspendBy: 14000 } },
    { case: 'bug 2: balance -₹1, spend ₹5 is ₹6 short', spent: 100100, amount: 500, expected: { available: -100, shortfall: 600, overspendBy: 600 } },
  ])('not enough, $case', async ({ spent, amount, expected }) => {
    const { services } = await setup([credit('c-dec', 'food', 100000), entry('spent', { amount: spent })]);
    expect(await services.ledger.addExpense({ walletId: 'food', amount })).toEqual({ status: 'not-enough', ...expected });
  });

  it('saves a confirmed manual debit in this period and emits', async () => {
    const { repos, services, events } = await setup(funded);
    const result = await services.ledger.addExpense({ walletId: 'food', amount: 10000, note: 'Cash lunch' });
    if (result.status !== 'added') throw new Error('expected added');
    expect(await repos.entries.get(result.entry.id)).toEqual({
      id: result.entry.id, walletId: 'food', kind: 'debit', status: 'confirmed', amount: 10000, periodKey: '2026-12', occurredAt: NOW, resolvedAt: NOW,
      source: 'manual', verification: 'manual', merchantUpiId: null, merchantName: null, merchantMcc: null, upiRef: null, smsId: null, note: 'Cash lunch', overspend: false,
    });
    expect(events).toEqual([{ type: 'entries-changed', walletIds: ['food'] }]);
  });

  it('not enough writes nothing', async () => {
    const { repos, services, events } = await setup(funded);
    await services.ledger.addExpense({ walletId: 'food', amount: 50000 });
    expect((await repos.entries.list({ walletId: 'food', direction: 'out', limit: 50 })).items).toHaveLength(1);
    expect(events).toEqual([]);
  });

  it.each<{ case: string; given: Partial<AddExpenseInput>; expected: string }>([
    { case: 'zero amount', given: { amount: 0 }, expected: 'Enter an amount.' },
    { case: 'negative amount', given: { amount: -5 }, expected: 'Enter an amount.' },
    { case: 'fraction of a paisa', given: { amount: 10.5 }, expected: 'Enter an amount.' },
    { case: 'last month is not allowed', given: { day: '2026-11-30' }, expected: 'Pick a day in this month.' },
    { case: 'a future day is not allowed', given: { day: '2026-12-21' }, expected: 'Pick today or an earlier day.' },
    { case: 'a bad day', given: { day: '2026-12-32' }, expected: 'Pick a valid date.' },
    { case: 'unknown wallet', given: { walletId: 'nope' }, expected: "This wallet doesn't exist any more." },
    { case: 'archived wallet', given: { walletId: 'old' }, expected: 'This wallet is archived.' },
    { case: 'note too long', given: { note: 'x'.repeat(101) }, expected: 'Keep the note to 100 characters.' },
  ])('rejects $case', async ({ given, expected }) => {
    const { services } = await setup(funded);
    await expect(services.ledger.addExpense({ walletId: 'food', amount: 10000, ...given })).rejects.toThrow(expected);
  });
});

// SPEC.md F5 and section 5 (pending banner, cancel returns the money).
describe('LedgerService entry actions', () => {
  it.each<{ case: string; act: 'cancelPending' | 'markRefunded' | 'deleteManual'; id: string; expected: { status?: string; deleted?: boolean; available: number } }>([
    { case: 'cancel a pending payment returns the money', act: 'cancelPending', id: 'd2', expected: { status: 'cancelled', available: 80000 } },
    { case: 'mark a confirmed debit refunded', act: 'markRefunded', id: 'd1', expected: { status: 'cancelled', available: 95000 } },
    { case: 'delete a manual expense', act: 'deleteManual', id: 'd1', expected: { deleted: true, available: 95000 } },
  ])('$case', async ({ act, id, expected }) => {
    const { repos, services, events } = await setup(SEED);
    await services.ledger[act](id);
    const after = await repos.entries.get(id);
    if (expected.deleted) expect(after).toBeNull();
    else expect(after).toMatchObject({ status: expected.status });
    expect((await services.wallets.get('food')).available).toBe(expected.available);
    expect(events).toEqual([{ type: 'entries-changed', walletIds: ['food'] }]);
  });

  it('cancel sets resolvedAt', async () => {
    const { repos, services } = await setup(SEED);
    await services.ledger.cancelPending('d2');
    expect((await repos.entries.get('d2'))?.resolvedAt).toBe(NOW);
  });

  it.each<{ case: string; act: 'cancelPending' | 'markRefunded' | 'deleteManual'; id: string; expected: string }>([
    { case: 'cancel a confirmed debit', act: 'cancelPending', id: 'd1', expected: 'Only a pending payment can be cancelled.' },
    { case: 'refund a pending payment', act: 'markRefunded', id: 'd2', expected: 'Only a paid expense can be marked as refunded.' },
    { case: 'refund a cancelled debit', act: 'markRefunded', id: 'd3', expected: 'Only a paid expense can be marked as refunded.' },
    { case: 'refund a credit', act: 'markRefunded', id: 'c-dec', expected: 'Only a paid expense can be marked as refunded.' },
    { case: 'delete a QR payment', act: 'deleteManual', id: 'd2', expected: 'Only an expense you added by hand can be deleted.' },
    { case: 'delete a cycle credit', act: 'deleteManual', id: 'c-dec', expected: 'Only an expense you added by hand can be deleted.' },
    { case: 'unknown entry', act: 'cancelPending', id: 'nope', expected: "This entry doesn't exist any more." },
  ])('rejects $case', async ({ act, id, expected }) => {
    const { services, events } = await setup(SEED);
    await expect(services.ledger[act](id)).rejects.toThrow(expected);
    expect(events).toEqual([]);
  });

  // Pending (waiting for SMS) or cancelled (failed or refunded) payments that did go through.
  it.each<{ case: string; id: string; given?: Entry[]; wallets?: Wallet[]; expected: Partial<Entry>; available: number; walletId?: string }>([
    {
      case: 'pending payment marked paid: confirmed by you, balance unchanged',
      id: 'd2',
      expected: { status: 'confirmed', verification: 'manual', resolvedAt: NOW, overspend: false },
      available: 75000,
    },
    {
      case: 'cancelled payment marked paid: the money leaves the wallet again',
      id: 'd3',
      expected: { status: 'confirmed', verification: 'manual', resolvedAt: NOW, overspend: false },
      available: 68000,
    },
    {
      case: 'cancelled payment larger than the balance is marked paid as an overspend',
      id: 'big',
      given: [credit('c-dec', 'food', 10000), entry('big', { amount: 20000, status: 'cancelled', source: 'qr', verification: null })],
      expected: { status: 'confirmed', verification: 'manual', overspend: true },
      available: -10000,
    },
    {
      case: 'cancelled payment of exactly the balance is not an overspend',
      id: 'exact',
      given: [credit('c-dec', 'food', 20000), entry('exact', { amount: 20000, status: 'cancelled', source: 'qr', verification: null })],
      expected: { status: 'confirmed', verification: 'manual', overspend: false },
      available: 0,
    },
    {
      case: 'cancelled payment in Other with no monthly amount is never an overspend',
      id: 'o1',
      given: [entry('o1', { walletId: 'other', amount: 20000, status: 'cancelled', source: 'qr', verification: null })],
      expected: { status: 'confirmed', verification: 'manual', overspend: false },
      available: -20000,
      walletId: 'other',
    },
    {
      case: 'refunded SMS-verified payment marked paid keeps its bank SMS proof',
      id: 'r1',
      given: [credit('c-dec', 'food', 100000), entry('r1', { amount: 20000, status: 'cancelled', source: 'qr', verification: 'sms', upiRef: '612345678901', smsId: 's1' })],
      expected: { status: 'confirmed', verification: 'sms', upiRef: '612345678901', overspend: false },
      available: 80000,
    },
    {
      // .scratch/payment-signals/spec.md: verification strength is auto, manual, notification, sms. It only rises.
      case: 'refunded notification-verified payment marked paid keeps its notification proof',
      id: 'r2',
      given: [credit('c-dec', 'food', 100000), entry('r2', { amount: 20000, status: 'cancelled', source: 'qr', verification: 'notification', smsId: 'n-gpay-1' })],
      expected: { status: 'confirmed', verification: 'notification', overspend: false },
      available: 80000,
    },
    {
      case: 'refunded auto-confirmed payment marked paid becomes manual',
      id: 'r3',
      given: [credit('c-dec', 'food', 100000), entry('r3', { amount: 20000, status: 'cancelled', source: 'qr', verification: 'auto' })],
      expected: { status: 'confirmed', verification: 'manual', overspend: false },
      available: 80000,
    },
  ])('mark paid: $case', async ({ id, given, expected, available, walletId = 'food' }) => {
    const { repos, services, events } = await setup(given ?? SEED);
    await services.ledger.markPaid(id);
    expect(await repos.entries.get(id)).toMatchObject(expected);
    expect((await services.wallets.get(walletId)).available).toBe(available);
    expect(events).toEqual([{ type: 'entries-changed', walletIds: [walletId] }]);
  });

  it.each<{ case: string; id: string; given?: Entry[]; expected: string }>([
    { case: 'a confirmed debit', id: 'd1', expected: 'Only a pending or cancelled payment can be marked as paid.' },
    { case: 'a credit', id: 'c-dec', expected: 'Only a pending or cancelled payment can be marked as paid.' },
    { case: 'an unknown entry', id: 'nope', expected: "This entry doesn't exist any more." },
    {
      case: 'a cancelled payment whose wallet is gone',
      id: 'lost',
      given: [entry('lost', { walletId: 'gone', amount: 20000, status: 'cancelled', source: 'qr', verification: null })],
      expected: "This wallet doesn't exist any more.",
    },
  ])('mark paid rejects $case', async ({ id, given, expected }) => {
    const { repos, services, events } = await setup(given ?? SEED);
    const before = await repos.entries.get(id);
    await expect(services.ledger.markPaid(id)).rejects.toThrow(expected);
    expect(await repos.entries.get(id)).toEqual(before);
    expect(events).toEqual([]);
  });

  it('move a confirmed debit to another wallet', async () => {
    const { repos, services, events } = await setup(SEED);
    await services.ledger.moveToWallet('d1', 'fun');
    expect(await repos.entries.get('d1')).toMatchObject({ walletId: 'fun', periodKey: '2026-12' });
    expect((await services.wallets.get('fun')).available).toBe(50000 - 1000 - 20000);
    expect(events).toEqual([{ type: 'entries-changed', walletIds: ['food', 'fun'] }]);
  });

  it.each<{ case: string; id: string; to: string; expected: string }>([
    { case: 'same wallet', id: 'd1', to: 'food', expected: "It's already in that wallet." },
    { case: 'archived wallet', id: 'd1', to: 'old', expected: 'That wallet is archived.' },
    { case: 'unknown wallet', id: 'd1', to: 'nope', expected: "This wallet doesn't exist any more." },
    { case: 'pending payment', id: 'd2', to: 'fun', expected: 'Only a paid expense can be moved.' },
    { case: 'cycle credit', id: 'c-dec', to: 'fun', expected: 'Only a paid expense can be moved.' },
  ])('move rejects $case', async ({ id, to, expected }) => {
    const { services } = await setup(SEED);
    await expect(services.ledger.moveToWallet(id, to)).rejects.toThrow(expected);
  });
});

describe('LedgerService.listPending', () => {
  const pending = [
    entry('p2', { walletId: 'fun', status: 'pending', occurredAt: '2026-12-20T04:00:00.000Z', source: 'qr', verification: null }),
    entry('p1', { status: 'pending', occurredAt: '2026-12-20T03:00:00.000Z', source: 'qr', verification: null }),
    entry('done', {}),
  ];

  it.each<{ case: string; walletId?: string; expected: string[] }>([
    { case: 'every wallet, oldest first', expected: ['p1', 'p2'] },
    { case: 'one wallet', walletId: 'fun', expected: ['p2'] },
    { case: 'a wallet with none', walletId: 'other', expected: [] },
  ])('$case', async ({ walletId, expected }) => {
    const { services } = await setup(pending);
    expect((await services.ledger.listPending(walletId)).map((e) => e.id)).toEqual(expected);
  });
});
