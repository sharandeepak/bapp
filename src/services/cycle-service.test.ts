import { wallet } from '@/repositories/wallets/contract';
import { testServices } from '@/testing/services';
import type { EntryKind, EntryTotal, Wallet } from '@/types/ledger';

import { runCycle, type CycleDraft, type CycleState } from './cycle-service';

// Times are in Asia/Kolkata (npm test sets TZ), so local midnight on the 1st is 18:30 UTC the day before.
const DEC_START = '2026-11-30T18:30:00.000Z';
const JAN_START = '2026-12-31T18:30:00.000Z';
const FEB_START = '2027-01-31T18:30:00.000Z';
const NOW_DEC = '2026-12-20T04:30:00.000Z';
const NOW_JAN = '2027-01-03T04:30:00.000Z';
const NOW_FEB = '2027-02-10T04:30:00.000Z';

const food = wallet('food', { monthlyAmount: 100000, unusedMoney: 'expire' });
const fun = wallet('fun', { monthlyAmount: 50000, unusedMoney: 'carry', sortOrder: 1 });
const other = wallet('other', { monthlyAmount: 0, unusedMoney: 'carry', isSystem: true, sortOrder: 2 });

const t = (walletId: string, kind: EntryKind, amount: number, periodKey = '2026-12'): EntryTotal => ({
  walletId, kind, status: 'confirmed', periodKey, amount, count: 1,
});
const credit = (walletId: string, amount: number, periodKey: string, occurredAt: string): CycleDraft => ({ walletId, kind: 'credit', amount, periodKey, occurredAt });
const expire = (walletId: string, amount: number, periodKey: string, occurredAt: string): CycleDraft => ({ walletId, kind: 'expire', amount, periodKey, occurredAt });

// SPEC.md section 2: monthly cycle. A7, A8, A9 and section 12 "clock moved backwards".
describe('runCycle', () => {
  it.each<{ case: string; state: CycleState; now: string; expected: { cycleKey: string; entries: CycleDraft[] } }>([
    {
      case: 'first run credits only the current period, dated now',
      state: { lastCycleKey: null, wallets: [food, fun, other], totals: [] },
      now: NOW_DEC,
      expected: { cycleKey: '2026-12', entries: [credit('food', 100000, '2026-12', NOW_DEC), credit('fun', 50000, '2026-12', NOW_DEC)] },
    },
    {
      case: 'first run with no wallets saves the period and adds nothing',
      state: { lastCycleKey: null, wallets: [], totals: [] },
      now: NOW_DEC,
      expected: { cycleKey: '2026-12', entries: [] },
    },
    {
      case: 'rerun in the same period is idempotent',
      state: { lastCycleKey: '2026-12', wallets: [food, fun], totals: [t('food', 'credit', 100000), t('fun', 'credit', 50000)] },
      now: NOW_DEC,
      expected: { cycleKey: '2026-12', entries: [] },
    },
    {
      case: 'new month: expire mode expires the positive balance, then credits',
      state: { lastCycleKey: '2026-12', wallets: [food], totals: [t('food', 'credit', 100000), t('food', 'debit', 64000)] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [expire('food', 36000, '2027-01', JAN_START), credit('food', 100000, '2027-01', JAN_START)] },
    },
    {
      case: 'new month: carry mode keeps the balance and credits',
      state: { lastCycleKey: '2026-12', wallets: [fun], totals: [t('fun', 'credit', 50000), t('fun', 'debit', 10000)] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [credit('fun', 50000, '2027-01', JAN_START)] },
    },
    {
      case: 'zero balance in expire mode adds no expire',
      state: { lastCycleKey: '2026-12', wallets: [food], totals: [t('food', 'credit', 100000), t('food', 'debit', 100000)] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [credit('food', 100000, '2027-01', JAN_START)] },
    },
    {
      case: 'negative balance in expire mode is never expired and carries',
      state: { lastCycleKey: '2026-12', wallets: [food], totals: [t('food', 'credit', 100000), t('food', 'debit', 106000)] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [credit('food', 100000, '2027-01', JAN_START)] },
    },
    {
      case: 'negative balance in carry mode carries',
      state: { lastCycleKey: '2026-12', wallets: [fun], totals: [t('fun', 'credit', 50000), t('fun', 'debit', 60000)] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [credit('fun', 50000, '2027-01', JAN_START)] },
    },
    {
      case: 'skipped months are caught up in order; each month expires the last credit',
      state: { lastCycleKey: '2026-12', wallets: [food, fun], totals: [t('food', 'credit', 100000), t('food', 'debit', 30000), t('fun', 'credit', 50000)] },
      now: NOW_FEB,
      expected: {
        cycleKey: '2027-02',
        entries: [
          expire('food', 70000, '2027-01', JAN_START), credit('food', 100000, '2027-01', JAN_START), credit('fun', 50000, '2027-01', JAN_START),
          expire('food', 100000, '2027-02', FEB_START), credit('food', 100000, '2027-02', FEB_START), credit('fun', 50000, '2027-02', FEB_START),
        ],
      },
    },
    {
      case: 'catching up after a negative month: the credit first covers the debt, then the rest expires',
      state: { lastCycleKey: '2026-12', wallets: [food], totals: [t('food', 'credit', 100000), t('food', 'debit', 120000)] },
      now: NOW_FEB,
      expected: {
        cycleKey: '2027-02',
        entries: [credit('food', 100000, '2027-01', JAN_START), expire('food', 80000, '2027-02', FEB_START), credit('food', 100000, '2027-02', FEB_START)],
      },
    },
    {
      case: 'archived wallets are skipped',
      state: { lastCycleKey: '2026-12', wallets: [food, { ...fun, archivedAt: NOW_DEC }], totals: [t('fun', 'credit', 50000)] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [credit('food', 100000, '2027-01', JAN_START)] },
    },
    {
      case: '"Other" with no monthly amount gets no credit',
      state: { lastCycleKey: '2026-12', wallets: [other], totals: [t('other', 'debit', 5000)] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [] },
    },
    {
      case: 'clock moved backwards removes nothing and keeps the saved period',
      state: { lastCycleKey: '2027-01', wallets: [food], totals: [t('food', 'credit', 100000, '2027-01')] },
      now: NOW_DEC,
      expected: { cycleKey: '2027-01', entries: [] },
    },
    {
      case: 'rerun after a write that saved entries but not the period skips filled slots',
      state: { lastCycleKey: '2026-12', wallets: [food], totals: [t('food', 'credit', 100000), t('food', 'expire', 10000, '2027-01'), t('food', 'credit', 100000, '2027-01')] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [] },
    },
    {
      case: 'a wallet added or restored this period gets its credit now',
      state: { lastCycleKey: '2026-12', wallets: [food, fun], totals: [t('food', 'credit', 100000)] },
      now: NOW_DEC,
      expected: { cycleKey: '2026-12', entries: [credit('fun', 50000, '2026-12', NOW_DEC)] },
    },
    {
      case: 'a restored expire wallet loses last month leftovers before its credit',
      state: { lastCycleKey: '2026-12', wallets: [food], totals: [t('food', 'credit', 100000, '2026-11'), t('food', 'debit', 40000, '2026-11')] },
      now: NOW_DEC,
      expected: { cycleKey: '2026-12', entries: [expire('food', 60000, '2026-12', NOW_DEC), credit('food', 100000, '2026-12', NOW_DEC)] },
    },
    {
      case: 'cancelled debits do not lower the expired amount',
      state: { lastCycleKey: '2026-12', wallets: [food], totals: [t('food', 'credit', 100000), { ...t('food', 'debit', 40000), status: 'cancelled' }] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [expire('food', 100000, '2027-01', JAN_START), credit('food', 100000, '2027-01', JAN_START)] },
    },
    {
      case: 'a debit made this month before the cycle ran does not lower last month expire',
      state: { lastCycleKey: '2026-12', wallets: [food], totals: [t('food', 'credit', 100000), t('food', 'debit', 40000), t('food', 'debit', 30000, '2027-01')] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [expire('food', 60000, '2027-01', JAN_START), credit('food', 100000, '2027-01', JAN_START)] },
    },
    {
      case: 'a debit made this month before the cycle ran does not lower a restored wallet expire',
      state: { lastCycleKey: '2026-12', wallets: [food], totals: [t('food', 'credit', 100000, '2026-11'), t('food', 'debit', 20000)] },
      now: NOW_DEC,
      expected: { cycleKey: '2026-12', entries: [expire('food', 100000, '2026-12', NOW_DEC), credit('food', 100000, '2026-12', NOW_DEC)] },
    },
    {
      case: 'pending debits lower the expired amount',
      state: { lastCycleKey: '2026-12', wallets: [food], totals: [t('food', 'credit', 100000), { ...t('food', 'debit', 40000), status: 'pending' }] },
      now: NOW_JAN,
      expected: { cycleKey: '2027-01', entries: [expire('food', 60000, '2027-01', JAN_START), credit('food', 100000, '2027-01', JAN_START)] },
    },
  ])('$case', ({ state, now, expected }) => {
    expect(runCycle(state, now)).toEqual(expected);
  });

  it('periods are local: 1 Jan 00:10 in India is already January', () => {
    const result = runCycle({ lastCycleKey: '2026-12', wallets: [fun], totals: [] }, '2026-12-31T18:40:00.000Z');
    expect(result.cycleKey).toBe('2027-01');
  });
});

async function onboardedServices(now: string, wallets: Wallet[], lastCycleKey: string | null) {
  const { repos, services } = testServices(now);
  await repos.wallets.insertMany(wallets, now);
  await repos.settings.set('onboardedAt', '2026-11-01T00:00:00.000Z', now);
  if (lastCycleKey) await repos.settings.set('lastCycleKey', lastCycleKey, now);
  return { repos, services };
}

describe('CycleService.run', () => {
  it.each<{ case: string; onboarded: boolean; lastCycleKey: string | null; now: string; expected: { periodKey: string | null; inserted: number; saved: string | null } }>([
    { case: 'not onboarded does nothing', onboarded: false, lastCycleKey: null, now: NOW_DEC, expected: { periodKey: null, inserted: 0, saved: null } },
    { case: 'first run credits and saves the period', onboarded: true, lastCycleKey: null, now: NOW_DEC, expected: { periodKey: '2026-12', inserted: 2, saved: '2026-12' } },
    { case: 'next month credits and saves the new period', onboarded: true, lastCycleKey: '2026-11', now: NOW_DEC, expected: { periodKey: '2026-12', inserted: 2, saved: '2026-12' } },
    { case: 'clock moved backwards keeps the saved period', onboarded: true, lastCycleKey: '2027-01', now: NOW_DEC, expected: { periodKey: '2027-01', inserted: 0, saved: '2027-01' } },
  ])('$case', async ({ onboarded, lastCycleKey, now, expected }) => {
    const { repos, services } = onboarded ? await onboardedServices(now, [food, fun, other], lastCycleKey) : testServices(now);
    const result = await services.cycle.run();
    expect(result).toEqual({ periodKey: expected.periodKey, inserted: expected.inserted });
    expect(await repos.settings.get('lastCycleKey')).toBe(expected.saved);
  });

  it('saves cycle entries as confirmed cycle rows and emits one entries-changed', async () => {
    const { repos, services } = await onboardedServices(NOW_DEC, [food, fun, other], null);
    const events: unknown[] = [];
    services.events.subscribe((e) => events.push(e));
    await services.cycle.run();
    const page = await repos.entries.list({ direction: 'all', limit: 50 });
    expect(page.items.map(({ walletId, kind, status, source, verification, amount }) => ({ walletId, kind, status, source, verification, amount }))).toEqual(
      expect.arrayContaining([
        { walletId: 'food', kind: 'credit', status: 'confirmed', source: 'cycle', verification: null, amount: 100000 },
        { walletId: 'fun', kind: 'credit', status: 'confirmed', source: 'cycle', verification: null, amount: 50000 },
      ]),
    );
    expect(events).toEqual([{ type: 'entries-changed', walletIds: ['food', 'fun'] }]);
  });

  it('two runs at once share one run and write each credit once', async () => {
    const { repos, services } = await onboardedServices(NOW_DEC, [food, fun], null);
    const [a, b] = await Promise.all([services.cycle.run(), services.cycle.run()]);
    expect([a, b]).toEqual([{ periodKey: '2026-12', inserted: 2 }, { periodKey: '2026-12', inserted: 2 }]);
    expect((await repos.entries.list({ direction: 'all', limit: 50 })).items).toHaveLength(2);
  });

  it('a second run emits nothing', async () => {
    const { services } = await onboardedServices(NOW_DEC, [food], null);
    await services.cycle.run();
    const events: unknown[] = [];
    services.events.subscribe((e) => events.push(e));
    await expect(services.cycle.run()).resolves.toEqual({ periodKey: '2026-12', inserted: 0 });
    expect(events).toEqual([]);
  });
});

describe('runCycle and DEC_START', () => {
  it('catch-up entries for December are dated local midnight on 1 Dec', () => {
    const result = runCycle({ lastCycleKey: '2026-11', wallets: [fun], totals: [] }, NOW_DEC);
    expect(result.entries).toEqual([credit('fun', 50000, '2026-12', DEC_START)]);
  });
});
