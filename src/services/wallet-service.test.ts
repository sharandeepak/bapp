import { entry } from '@/repositories/entries/contract';
import { wallet } from '@/repositories/wallets/contract';
import { testServices } from '@/testing/services';
import type { Entry, Wallet, WalletInput } from '@/types/ledger';
import type { UpiAppId } from '@/types/settings';

import { walletFlags, WalletError, validateWalletInput } from './wallet-service';

const NOW = '2026-12-20T04:30:00.000Z';
const JAN_START = '2026-12-31T18:30:00.000Z'; // local midnight 1 Jan in India

const input = (over: Partial<WalletInput> = {}): WalletInput => ({
  name: 'Food', icon: '🍜', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 100000, unusedMoney: 'expire', ...over,
});

async function setup(wallets: Wallet[] = [], entries: Entry[] = [], onboarded = true) {
  const { repos, services } = testServices(NOW);
  await repos.wallets.insertMany(wallets, NOW);
  for (const e of entries) await repos.entries.insert(e, NOW);
  if (onboarded) {
    await repos.settings.set('onboardedAt', NOW, NOW);
    await repos.settings.set('lastCycleKey', '2026-12', NOW);
  }
  const events: unknown[] = [];
  services.events.subscribe((e) => events.push(e));
  return { repos, services, events };
}

const credit = (id: string, walletId: string, amount: number) => entry(id, { walletId, kind: 'credit', source: 'cycle', verification: null, amount });
const debit = (id: string, walletId: string, amount: number, over: Partial<Entry> = {}) => entry(id, { walletId, amount, ...over });
const other = wallet('other', { name: 'Other', monthlyAmount: 0, isSystem: true, unusedMoney: 'carry', colorKey: 'sand', sortOrder: 9 });

// design/README.md: Low tag under 25% of the monthly amount left; Overspent when negative.
describe('walletFlags', () => {
  it.each<{ case: string; monthlyAmount: number; available: number; expected: { isLow: boolean; isOverspent: boolean } }>([
    { case: 'plenty left', monthlyAmount: 100000, available: 60000, expected: { isLow: false, isOverspent: false } },
    { case: 'exactly 25% left is not low', monthlyAmount: 100000, available: 25000, expected: { isLow: false, isOverspent: false } },
    { case: 'one paisa under 25% is low', monthlyAmount: 100000, available: 24999, expected: { isLow: true, isOverspent: false } },
    { case: 'zero left is low', monthlyAmount: 100000, available: 0, expected: { isLow: true, isOverspent: false } },
    { case: 'negative is overspent, not low', monthlyAmount: 100000, available: -1, expected: { isLow: false, isOverspent: true } },
    { case: 'carry above the monthly amount is not low', monthlyAmount: 100000, available: 150000, expected: { isLow: false, isOverspent: false } },
    { case: 'no monthly amount is never low', monthlyAmount: 0, available: 0, expected: { isLow: false, isOverspent: false } },
    { case: 'no monthly amount can still be overspent', monthlyAmount: 0, available: -5000, expected: { isLow: false, isOverspent: true } },
  ])('$case', ({ monthlyAmount, available, expected }) => {
    expect(walletFlags(monthlyAmount, available)).toEqual(expected);
  });
});

// SPEC.md F1 and F7: wallet fields.
describe('validateWalletInput', () => {
  it.each<{ case: string; input: WalletInput; taken?: string[]; expected: WalletInput | string }>([
    { case: 'valid input passes, name trimmed', input: input({ name: '  Food  ' }), expected: input() },
    { case: 'empty name', input: input({ name: '   ' }), expected: 'Give the wallet a name.' },
    { case: '24 characters is the limit', input: input({ name: 'x'.repeat(24) }), expected: input({ name: 'x'.repeat(24) }) },
    { case: '25 characters is too long', input: input({ name: 'x'.repeat(25) }), expected: 'Keep the name to 24 characters.' },
    { case: 'empty icon', input: input({ icon: ' ' }), expected: 'Pick an icon.' },
    { case: 'unknown colour', input: input({ colorKey: 'black' as never }), expected: 'Pick a colour.' },
    { case: 'unknown tag', input: input({ categoryTag: 'rent' as never }), expected: 'Pick a tag from the list.' },
    { case: 'no tag is fine', input: input({ categoryTag: null }), expected: input({ categoryTag: null }) },
    { case: 'zero monthly amount', input: input({ monthlyAmount: 0 }), expected: 'Enter a monthly amount.' },
    { case: 'negative monthly amount', input: input({ monthlyAmount: -100 }), expected: 'Enter a monthly amount.' },
    { case: 'fraction of a paisa', input: input({ monthlyAmount: 10.5 }), expected: 'Enter a monthly amount.' },
    { case: 'one paisa is allowed', input: input({ monthlyAmount: 1 }), expected: input({ monthlyAmount: 1 }) },
    { case: 'unknown unused money mode', input: input({ unusedMoney: 'keep' as never }), expected: 'Choose expire or carry over.' },
    { case: 'name taken, any case', input: input({ name: 'food' }), taken: ['Food'], expected: 'You already have a wallet called food.' },
  ])('$case', ({ input: given, taken = [], expected }) => {
    if (typeof expected === 'string') {
      expect(() => validateWalletInput(given, taken)).toThrow(new WalletError('invalid', expected));
    } else {
      expect(validateWalletInput(given, taken)).toEqual(expected);
    }
  });
});

// SPEC.md sections 2 and 7 (F4), design/README.md: wallet tiles and Home summary.
describe('WalletService.overview', () => {
  it.each<{ case: string; wallets: Wallet[]; entries: Entry[]; expected: { ids: string[]; totalLeft: number; totalMonthly: number } }>([
    { case: 'no wallets', wallets: [], entries: [], expected: { ids: [], totalLeft: 0, totalMonthly: 0 } },
    {
      case: 'sums active budget wallets; "Other" and archived are left out of totals',
      wallets: [wallet('food'), wallet('fun', { sortOrder: 1, monthlyAmount: 50000 }), wallet('old', { archivedAt: NOW }), other],
      entries: [credit('c1', 'food', 100000), debit('d1', 'food', 30000), credit('c2', 'fun', 50000), debit('d2', 'other', 7000)],
      expected: { ids: ['food', 'fun', 'other'], totalLeft: 120000, totalMonthly: 150000 },
    },
    {
      case: 'an overspent wallet lowers total left',
      wallets: [wallet('food'), wallet('fun', { sortOrder: 1, monthlyAmount: 50000 })],
      entries: [credit('c1', 'food', 100000), debit('d1', 'food', 110000), credit('c2', 'fun', 50000)],
      expected: { ids: ['food', 'fun'], totalLeft: 40000, totalMonthly: 150000 },
    },
  ])('$case', async ({ wallets, entries, expected }) => {
    const { services } = await setup(wallets, entries);
    const result = await services.wallets.overview();
    expect({ ids: result.wallets.map((w) => w.id), totalLeft: result.totalLeft, totalMonthly: result.totalMonthly }).toEqual(expected);
    expect(result.periodKey).toBe('2026-12');
    expect(result.nextCreditAt).toBe(JAN_START);
  });

  it('each wallet carries its balance and flags', async () => {
    const { services } = await setup(
      [wallet('food')],
      [credit('c1', 'food', 100000), debit('d1', 'food', 60000), debit('d2', 'food', 20000, { status: 'pending' }), debit('d3', 'food', 5000, { status: 'cancelled' }), debit('d4', 'food', 1000, { periodKey: '2026-11', occurredAt: '2026-11-20T04:30:00.000Z' })],
    );
    const [food] = (await services.wallets.overview()).wallets;
    expect(food).toEqual({
      ...wallet('food'), available: 19000, spentThisPeriod: 80000, spendsThisPeriod: 2, pending: 20000, spentShare: 0.8, hasLimit: true, isLow: true, isOverspent: false,
    });
  });

  it.each<{ case: string; monthlyAmount: number; spent: number; expected: number | null }>([
    { case: 'spent share is capped at 1', monthlyAmount: 100000, spent: 150000, expected: 1 },
    { case: 'no limit has no spent share', monthlyAmount: 0, spent: 1000, expected: null },
  ])('$case', async ({ monthlyAmount, spent, expected }) => {
    const { services } = await setup([wallet('w', { monthlyAmount })], [debit('d', 'w', spent)]);
    expect((await services.wallets.overview()).wallets[0].spentShare).toBe(expected);
  });
});

describe('WalletService.list and get', () => {
  it.each<{ case: string; includeArchived: boolean; expected: string[] }>([
    { case: 'active only by default', includeArchived: false, expected: ['food', 'other'] },
    { case: 'archived on request', includeArchived: true, expected: ['food', 'old', 'other'] },
  ])('$case', async ({ includeArchived, expected }) => {
    const { services } = await setup([wallet('food'), wallet('old', { archivedAt: NOW, sortOrder: 1 }), other]);
    expect((await services.wallets.list({ includeArchived })).map((w) => w.id)).toEqual(expected);
  });

  it.each<{ case: string; id: string; expected: string | null }>([
    { case: 'get returns an archived wallet too', id: 'old', expected: 'old' },
    { case: 'get of an unknown id throws not-found', id: 'nope', expected: null },
  ])('$case', async ({ id, expected }) => {
    const { services } = await setup([wallet('old', { archivedAt: NOW })]);
    if (expected) expect((await services.wallets.get(id)).id).toBe(expected);
    else await expect(services.wallets.get(id)).rejects.toThrow(new WalletError('not-found', "This wallet doesn't exist any more."));
  });

  it('get carries its balance and this period\'s spend count', async () => {
    const { services } = await setup(
      [wallet('food'), wallet('fun', { sortOrder: 1 })],
      [credit('c1', 'food', 100000), debit('d1', 'food', 30000), debit('d2', 'food', 10000, { status: 'pending' }), debit('d3', 'food', 5000, { status: 'cancelled' }), debit('d4', 'food', 1000, { periodKey: '2026-11', occurredAt: '2026-11-20T04:30:00.000Z' }), debit('d5', 'fun', 2000)],
    );
    const food = await services.wallets.get('food');
    expect({ available: food.available, spentThisPeriod: food.spentThisPeriod, spendsThisPeriod: food.spendsThisPeriod }).toEqual({ available: 59000, spentThisPeriod: 40000, spendsThisPeriod: 2 });
  });
});

// SPEC.md F1: onboarding, A4 ("Other"), A7 (first month credited in full).
describe('WalletService.completeOnboarding', () => {
  it.each<{ case: string; wallets: WalletInput[]; upiApps: UpiAppId[]; onboarded?: boolean; expected: string }>([
    { case: 'needs one wallet besides "Other"', wallets: [], upiApps: ['gpay'], expected: 'Add at least one wallet besides Other.' },
    { case: 'a wallet named Other clashes with the system wallet', wallets: [input({ name: 'other' })], upiApps: [], expected: 'You already have a wallet called other.' },
    { case: 'two wallets with one name', wallets: [input(), input({ name: 'FOOD' })], upiApps: [], expected: 'You already have a wallet called FOOD.' },
    { case: 'invalid wallet fields', wallets: [input({ monthlyAmount: 0 })], upiApps: [], expected: 'Enter a monthly amount.' },
    { case: 'unknown UPI app', wallets: [input()], upiApps: ['venmo' as never], expected: 'Pick UPI apps from the list.' },
    { case: 'duplicate UPI app', wallets: [input()], upiApps: ['gpay', 'gpay'], expected: 'Pick UPI apps from the list.' },
    { case: 'already onboarded', wallets: [input()], upiApps: ['gpay'], onboarded: true, expected: 'Setup is already done.' },
  ])('$case', async ({ wallets, upiApps, onboarded = false, expected }) => {
    const { repos, services } = await setup([], [], onboarded);
    await expect(services.wallets.completeOnboarding(wallets, upiApps)).rejects.toThrow(expected);
    if (!onboarded) expect(await repos.wallets.list({ includeArchived: true })).toEqual([]);
  });

  it('creates the wallets and one "Other", saves UPI apps, credits in full and marks onboarded', async () => {
    const { repos, services, events } = await setup([], [], false);
    const created = await services.wallets.completeOnboarding(
      [input({ name: ' Food ' }), input({ name: 'Entertainment', icon: '🎬', colorKey: 'apricot', categoryTag: 'entertainment', monthlyAmount: 50000, unusedMoney: 'carry' })],
      ['phonepe', 'gpay'],
    );
    expect(created.map(({ id, name, sortOrder, isSystem, monthlyAmount, colorKey, unusedMoney }) => ({ id, name, sortOrder, isSystem, monthlyAmount, colorKey, unusedMoney }))).toEqual([
      { id: 'id-1', name: 'Food', sortOrder: 0, isSystem: false, monthlyAmount: 100000, colorKey: 'lavender', unusedMoney: 'expire' },
      { id: 'id-2', name: 'Entertainment', sortOrder: 1, isSystem: false, monthlyAmount: 50000, colorKey: 'apricot', unusedMoney: 'carry' },
      { id: 'id-3', name: 'Other', sortOrder: 2, isSystem: true, monthlyAmount: 0, colorKey: 'sand', unusedMoney: 'carry' },
    ]);
    expect((await repos.wallets.list()).map((w) => w.id)).toEqual(['id-1', 'id-2', 'id-3']);
    expect(await repos.settings.get('upiApps')).toEqual(['phonepe', 'gpay']);
    expect(await repos.settings.get('preferredUpiApp')).toBe('phonepe');
    expect(await repos.settings.get('onboardedAt')).toBe(NOW);
    expect(await repos.settings.get('lastCycleKey')).toBe('2026-12');
    const overview = await services.wallets.overview();
    expect(overview.wallets.map((w) => w.available)).toEqual([100000, 50000, 0]);
    expect(events).toContainEqual({ type: 'wallets-changed' });
  });

  it('no UPI apps saves an empty list and no preferred app', async () => {
    const { repos, services } = await setup([], [], false);
    await services.wallets.completeOnboarding([input()], []);
    expect(await repos.settings.get('upiApps')).toEqual([]);
    expect(await repos.settings.get('preferredUpiApp')).toBeNull();
  });

  it('a retry after a failed finish keeps the saved wallets and does not add more', async () => {
    const { repos, services } = await setup([wallet('food', { name: 'Food' }), other], [], false);
    await services.wallets.completeOnboarding([input({ name: 'Snacks' })], ['gpay']);
    expect((await repos.wallets.list()).map((w) => w.id)).toEqual(['food', 'other']);
    expect(await repos.settings.get('onboardedAt')).toBe(NOW);
  });
});

// SPEC.md section 8 (Manage wallets), F7.
describe('WalletService.create', () => {
  it('adds before "Other", credits this month and emits', async () => {
    const { repos, services, events } = await setup([wallet('food', { name: 'Food', sortOrder: 0 }), other], [credit('c1', 'food', 100000)]);
    const created = await services.wallets.create(input({ name: 'Travel', monthlyAmount: 30000 }));
    expect((await repos.wallets.list()).map((w) => w.id)).toEqual(['food', created.id, 'other']);
    expect((await services.wallets.get(created.id)).available).toBe(30000);
    expect(events).toEqual(expect.arrayContaining([{ type: 'wallets-changed' }, { type: 'entries-changed', walletIds: [created.id] }]));
  });

  it('goes last when "Other" is not last', async () => {
    const { repos, services } = await setup([{ ...other, sortOrder: 0 }, wallet('food', { name: 'Food', sortOrder: 1 })]);
    const created = await services.wallets.create(input({ name: 'Travel' }));
    expect((await repos.wallets.list()).map((w) => w.id)).toEqual(['other', 'food', created.id]);
  });

  it.each<{ case: string; given: WalletInput; expected: string }>([
    { case: 'name taken by an active wallet', given: input({ name: 'FOOD' }), expected: 'You already have a wallet called FOOD.' },
    { case: 'invalid amount', given: input({ name: 'Travel', monthlyAmount: 0 }), expected: 'Enter a monthly amount.' },
  ])('$case', async ({ given, expected }) => {
    const { repos, services } = await setup([wallet('food', { name: 'Food' })]);
    await expect(services.wallets.create(given)).rejects.toThrow(expected);
    expect(await repos.wallets.list()).toHaveLength(1);
  });

  it('an archived wallet name can be reused', async () => {
    const { services } = await setup([wallet('food', { name: 'Food', archivedAt: NOW })]);
    await expect(services.wallets.create(input({ name: 'Food' }))).resolves.toMatchObject({ name: 'Food' });
  });
});

// SPEC.md F7 and A12: a new monthly amount applies from the next credit.
describe('WalletService.update', () => {
  it.each<{ case: string; given: Partial<WalletInput>; expected: { appliesFrom: string | null; available: number } }>([
    { case: 'new monthly amount applies from 1 Jan; this month stays', given: { monthlyAmount: 150000 }, expected: { appliesFrom: JAN_START, available: 100000 } },
    { case: 'same amount has no applies-from date', given: { name: 'Eats' }, expected: { appliesFrom: null, available: 100000 } },
  ])('$case', async ({ given, expected }) => {
    const { repos, services, events } = await setup([wallet('food', { name: 'Food' })], [credit('c1', 'food', 100000)]);
    const result = await services.wallets.update('food', { ...input(), ...given });
    expect(result.appliesFrom).toBe(expected.appliesFrom);
    expect((await services.wallets.get('food')).available).toBe(expected.available);
    expect(await repos.wallets.get('food')).toMatchObject(given);
    expect(events).toEqual([{ type: 'wallets-changed' }]);
  });

  it.each<{ case: string; id: string; given: WalletInput; expected: string }>([
    { case: 'unknown wallet', id: 'nope', given: input(), expected: "This wallet doesn't exist any more." },
    { case: 'name of another wallet', id: 'food', given: input({ name: 'fun' }), expected: 'You already have a wallet called fun.' },
    { case: '"Other" cannot get a monthly amount', id: 'other', given: input({ name: 'Other', monthlyAmount: 1000 }), expected: 'Other has no monthly amount.' },
  ])('$case', async ({ id, given, expected }) => {
    const { services } = await setup([wallet('food', { name: 'Food' }), wallet('fun', { name: 'Fun' }), other]);
    await expect(services.wallets.update(id, given)).rejects.toThrow(expected);
  });

  it('keeping its own name is allowed', async () => {
    const { services } = await setup([wallet('food', { name: 'Food' })]);
    await expect(services.wallets.update('food', input({ name: 'food' }))).resolves.toEqual({ appliesFrom: null });
  });

  it('"Other" can be renamed and recoloured with a zero amount', async () => {
    const { repos, services } = await setup([other]);
    await services.wallets.update('other', input({ name: 'Misc', colorKey: 'teal', monthlyAmount: 0, unusedMoney: 'carry', categoryTag: null }));
    expect(await repos.wallets.get('other')).toMatchObject({ name: 'Misc', colorKey: 'teal', monthlyAmount: 0, isSystem: true });
  });
});

// SPEC.md F7: archive hides the wallet and stops credits; history stays. Restore brings it back.
describe('WalletService.archive and restore', () => {
  it('archive hides the wallet, keeps its entries and skips its next credit', async () => {
    const { repos, services, events } = await setup([wallet('food', { name: 'Food' })], [credit('c1', 'food', 100000)]);
    await services.wallets.archive('food');
    expect(await repos.wallets.list()).toEqual([]);
    expect((await repos.entries.list({ walletId: 'food', direction: 'all', limit: 50 })).items).toHaveLength(1);
    expect(events).toEqual([{ type: 'wallets-changed' }]);
  });

  it.each<{ case: string; id: string; expected: string }>([
    { case: '"Other" cannot be archived', id: 'other', expected: "Other can't be archived." },
    { case: 'unknown wallet', id: 'nope', expected: "This wallet doesn't exist any more." },
  ])('$case', async ({ id, expected }) => {
    const { services } = await setup([other]);
    await expect(services.wallets.archive(id)).rejects.toThrow(expected);
  });

  it('archiving twice keeps the first time', async () => {
    const { repos, services } = await setup([wallet('food', { archivedAt: '2026-12-01T00:00:00.000Z' })]);
    await services.wallets.archive('food');
    expect((await repos.wallets.get('food'))?.archivedAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('restore shows the wallet again and credits a month it missed', async () => {
    const { repos, services } = await setup([wallet('food', { name: 'Food', archivedAt: '2026-11-10T00:00:00.000Z' })], [credit('c1', 'food', 100000)].map((e) => ({ ...e, periodKey: '2026-11', occurredAt: '2026-11-01T00:00:00.000Z' })));
    await services.wallets.restore('food');
    expect((await repos.wallets.list()).map((w) => w.id)).toEqual(['food']);
    // November's unused ₹1,000 expires, then December's credit lands.
    expect((await services.wallets.get('food')).available).toBe(100000);
    expect((await repos.entries.totals({ walletId: 'food' })).filter((t) => t.periodKey === '2026-12').map((t) => t.kind).sort()).toEqual(['credit', 'expire']);
  });

  it.each<{ case: string; wallets: Wallet[]; expected: string[] }>([
    { case: 'restore puts the wallet before "Other" when "Other" is last', wallets: [wallet('food', { name: 'Food', archivedAt: NOW, sortOrder: 20 }), wallet('fun', { name: 'Fun' }), other], expected: ['fun', 'food', 'other'] },
    { case: 'restore keeps its order when "Other" is not last', wallets: [wallet('food', { name: 'Food', archivedAt: NOW, sortOrder: 20 }), { ...other, sortOrder: 0 }, wallet('fun', { name: 'Fun', sortOrder: 1 })], expected: ['other', 'fun', 'food'] },
  ])('$case', async ({ wallets, expected }) => {
    const { repos, services } = await setup(wallets);
    await services.wallets.restore('food');
    expect((await repos.wallets.list()).map((w) => w.id)).toEqual(expected);
  });

  it('restore of a wallet whose name is now taken throws', async () => {
    const { services } = await setup([wallet('food', { name: 'Food', archivedAt: NOW }), wallet('food2', { name: 'food' })]);
    await expect(services.wallets.restore('food')).rejects.toThrow('You already have a wallet called Food. Rename it first.');
  });
});

describe('WalletService.reorder', () => {
  it('saves the new order and emits', async () => {
    const { repos, services, events } = await setup([wallet('a'), wallet('b', { sortOrder: 1 }), other]);
    await services.wallets.reorder(['other', 'b', 'a']);
    expect((await repos.wallets.list()).map((w) => w.id)).toEqual(['other', 'b', 'a']);
    expect(events).toEqual([{ type: 'wallets-changed' }]);
  });

  it.each<{ case: string; ids: string[] }>([
    { case: 'a missing active wallet', ids: ['a'] },
    { case: 'an unknown id', ids: ['a', 'b', 'x'] },
    { case: 'an archived wallet', ids: ['a', 'b', 'old'] },
    { case: 'a duplicate id', ids: ['a', 'a', 'b'] },
  ])('rejects $case', async ({ ids }) => {
    const { services } = await setup([wallet('a'), wallet('b', { sortOrder: 1 }), wallet('old', { archivedAt: NOW })]);
    await expect(services.wallets.reorder(ids)).rejects.toThrow('Your wallets changed. Try again.');
  });
});
