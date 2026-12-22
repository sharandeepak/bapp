import { entryTags, signedAmount, type EntryRow } from '@/services/ledger-service';
import type { WalletView } from '@/services/wallet-service';
import type { Entry, Wallet } from '@/types/ledger';

import {
  dateRangeLabel,
  entryCountLabel,
  entryDetailView,
  entryListState,
  entryRowView,
  entryTitle,
  flowSummary,
  groupByDay,
  initialsOf,
  leftShare,
  pendingText,
  rowTag,
  spendsLabel,
  verifyLine,
  walletNeighbours,
  walletTileView,
  type EntryRowView,
} from './entry-view';
import type { EntriesState } from './use-entries';

const entry = (id: string, over: Partial<Entry>): Entry => ({
  id, walletId: 'food', kind: 'debit', status: 'confirmed', amount: 1000, periodKey: '2026-11', occurredAt: '2026-11-10T04:30:00.000Z',
  resolvedAt: null, source: 'manual', verification: 'manual', merchantUpiId: null, merchantName: null, merchantMcc: null, upiRef: null,
  smsId: null, note: null, overspend: false, ...over,
});

const row = (over: Partial<Entry> = {}): EntryRow => {
  const e = entry('e1', over);
  return { ...e, signedAmount: signedAmount(e), tags: entryTags(e) };
};

// SPEC.md F4: each row shows the merchant or note.
describe('entryTitle', () => {
  it.each<{ case: string; over: Partial<Entry>; expected: string }>([
    { case: 'merchant name wins', over: { merchantName: 'Sharma Tea Stall', note: 'chai' }, expected: 'Sharma Tea Stall' },
    { case: 'note when no merchant', over: { merchantName: null, note: 'Coffee' }, expected: 'Coffee' },
    { case: 'cycle credit', over: { kind: 'credit', merchantName: null, note: null }, expected: 'Monthly top-up' },
    { case: 'expire', over: { kind: 'expire', merchantName: null, note: null }, expected: 'Unused money expired' },
    { case: 'adjust', over: { kind: 'adjust', merchantName: null, note: null }, expected: 'Adjustment' },
    { case: 'note beats a bare UPI ID', over: { merchantName: null, note: 'Chai', merchantUpiId: 'shop@ybl' }, expected: 'Chai' },
    { case: 'payment with only a UPI ID', over: { merchantName: null, note: null, merchantUpiId: 'shop@ybl' }, expected: 'shop@ybl' },
    { case: 'manual debit with nothing', over: { merchantName: null, note: null, merchantUpiId: null, source: 'manual' }, expected: 'Expense' },
    { case: 'assigned bank debit with nothing', over: { merchantName: null, note: null, merchantUpiId: null, source: 'sms' }, expected: 'Bank debit' },
    { case: 'notification debit with nothing', over: { merchantName: null, note: null, merchantUpiId: null, source: 'notification' }, expected: 'UPI payment' },
  ])('$case', ({ over, expected }) => {
    expect(entryTitle(row(over))).toBe(expected);
  });
});

describe('initialsOf', () => {
  it.each<{ case: string; title: string; expected: string }>([
    { case: 'two words', title: 'Fresh Mart', expected: 'FM' },
    { case: 'three words keep two', title: 'Sharma Tea Stall', expected: 'ST' },
    { case: 'one word', title: 'rapido', expected: 'R' },
    { case: 'symbols skipped', title: '& Co', expected: 'C' },
    { case: 'empty', title: '', expected: '' },
  ])('$case', ({ title, expected }) => {
    expect(initialsOf(title)).toBe(expected);
  });
});

// SPEC.md F4 row tags, one per row.
describe('rowTag', () => {
  it.each<{ case: string; tags: EntryRow['tags']; expected: ReturnType<typeof rowTag> }>([
    { case: 'none', tags: [], expected: undefined },
    { case: 'cancelled', tags: ['cancelled'], expected: 'cancelled' },
    { case: 'pending overspend shows pending', tags: ['pending', 'overspend'], expected: 'pending' },
    { case: 'verified overspend shows overspend', tags: ['verified', 'overspend'], expected: 'overspend' },
    { case: 'pending', tags: ['pending'], expected: 'pending' },
    { case: 'overspend alone', tags: ['overspend'], expected: 'overspend' },
    { case: 'not verified overspend shows overspend', tags: ['not-verified', 'overspend'], expected: 'overspend' },
    { case: 'not verified', tags: ['not-verified'], expected: 'notVerified' },
    { case: 'verified', tags: ['verified'], expected: 'verified' },
  ])('$case', ({ tags, expected }) => {
    expect(rowTag(tags)).toBe(expected);
  });
});

describe('entryRowView', () => {
  const emojiOf = (id: string) => (id === 'food' ? '🍜' : undefined);
  it.each<{ case: string; over: Partial<Entry>; style: 'initials' | 'walletEmoji'; expected: Partial<EntryRowView> }>([
    {
      case: 'debit with initials',
      over: { walletId: 'food', amount: 20000, merchantName: 'Sharma Tea Stall', occurredAt: '2026-11-26T04:54:00.000Z' },
      style: 'initials',
      expected: { title: 'Sharma Tea Stall', meta: '10:24 am, 26 Nov', dayKey: '2026-11-26', amount: 20000, direction: 'out', leading: { kind: 'initials', initials: 'ST' } },
    },
    { case: 'debit with the wallet emoji', over: { walletId: 'food', merchantName: 'Fresh Mart' }, style: 'walletEmoji', expected: { leading: { kind: 'emoji', emoji: '🍜' } } },
    { case: 'unknown wallet falls back to initials', over: { walletId: 'gone', merchantName: 'Fresh Mart' }, style: 'walletEmoji', expected: { leading: { kind: 'initials', initials: 'FM' } } },
    { case: 'credit is money in', over: { kind: 'credit', amount: 100000, merchantName: null }, style: 'walletEmoji', expected: { direction: 'in', amount: 100000, leading: { kind: 'moneyIn' } } },
    { case: 'positive adjust is money in', over: { kind: 'adjust', amount: 5000, merchantName: null, note: null }, style: 'initials', expected: { direction: 'in', amount: 5000, leading: { kind: 'moneyIn' } } },
    { case: 'expire is money out', over: { kind: 'expire', amount: 3000, merchantName: null, note: null }, style: 'initials', expected: { direction: 'out', amount: 3000, title: 'Unused money expired' } },
    { case: 'cancelled debit stays out with the Cancelled tag', over: { status: 'cancelled', amount: 20000, merchantName: 'Fresh Mart' }, style: 'initials', expected: { direction: 'out', amount: 20000, tag: 'cancelled' } },
    { case: 'symbols-only title falls back to the rupee sign', over: { merchantName: '&', amount: 100 }, style: 'initials', expected: { leading: { kind: 'initials', initials: '₹' } } },
    { case: 'negative adjust is money out', over: { kind: 'adjust', amount: -5000, merchantName: null, note: null }, style: 'initials', expected: { direction: 'out', amount: 5000 } },
  ])('$case', ({ over, style, expected }) => {
    const leading = style === 'initials' ? ({ style } as const) : ({ style, emojiOf } as const);
    expect(entryRowView(row(over), leading)).toMatchObject(expected);
  });
});

describe('groupByDay', () => {
  const r = (id: string, dayKey: string) => ({ id, dayKey }) as EntryRowView;
  it.each<{ case: string; rows: EntryRowView[]; expected: { label: string; ids: string[] }[] }>([
    { case: 'empty', rows: [], expected: [] },
    {
      case: 'consecutive days group in order',
      rows: [r('a', '2026-11-26'), r('b', '2026-11-26'), r('c', '2026-11-25'), r('d', '2026-11-01')],
      expected: [
        { label: 'Today', ids: ['a', 'b'] },
        { label: 'Yesterday', ids: ['c'] },
        { label: '1 Nov', ids: ['d'] },
      ],
    },
  ])('$case', ({ rows, expected }) => {
    expect(groupByDay(rows, '2026-11-26').map((g) => ({ label: g.label, ids: g.rows.map((x) => x.id) }))).toEqual(expected);
  });
});

const view = (over: Partial<WalletView> = {}): WalletView => ({
  id: 'food', name: 'Food', icon: '🍜', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 100000, unusedMoney: 'expire', period: 'monthly',
  isSystem: false, sortOrder: 0, archivedAt: null, available: 64000, spentThisPeriod: 36000, spendsThisPeriod: 9, pending: 0, spentShare: 0.36,
  hasLimit: true, isLow: false, isOverspent: false, ...over,
});

// design/README.md wallet tile: normal, low, overspent, no limit.
describe('walletTileView', () => {
  it.each<{ case: string; over: Partial<WalletView>; expected: { status: string; amount: number; progress: number } }>([
    { case: 'normal shows left and share left', over: {}, expected: { status: 'normal', amount: 64000, progress: 0.64 } },
    { case: 'low', over: { available: 12000, isLow: true }, expected: { status: 'low', amount: 12000, progress: 0.12 } },
    { case: 'overspent clamps the bar at 0', over: { available: -6000, isOverspent: true }, expected: { status: 'overspent', amount: -6000, progress: 0 } },
    { case: 'carry over above the monthly amount clamps at 1', over: { available: 150000 }, expected: { status: 'normal', amount: 150000, progress: 1 } },
    { case: 'no limit shows spent', over: { monthlyAmount: 0, hasLimit: false, spentShare: null, available: -34000, spentThisPeriod: 34000 }, expected: { status: 'noLimit', amount: 34000, progress: 0 } },
  ])('$case', ({ over, expected }) => {
    const tile = walletTileView(view(over));
    expect({ status: tile.status, amount: tile.amount, progress: tile.progress }).toEqual(expected);
  });
});

describe('spendsLabel', () => {
  it.each<{ case: string; count: number; expected: string }>([
    { case: 'zero', count: 0, expected: 'No spends' },
    { case: 'one', count: 1, expected: '1 spend' },
    { case: 'many', count: 9, expected: '9 spends' },
  ])('$case', ({ count, expected }) => {
    expect(spendsLabel(count)).toBe(expected);
  });
});

// SPEC.md section 5 pending banner.
describe('pendingText', () => {
  it.each<{ case: string; over: Partial<Entry>; expected: string }>([
    { case: 'merchant name', over: { amount: 20000, merchantName: 'Sharma Tea Stall' }, expected: 'Waiting for bank SMS. ₹200 to Sharma Tea Stall.' },
    { case: 'UPI ID only', over: { amount: 20000, merchantName: null, merchantUpiId: 'shop@ybl' }, expected: 'Waiting for bank SMS. ₹200 to shop@ybl.' },
    { case: 'neither', over: { amount: 20050, merchantName: null, merchantUpiId: null }, expected: 'Waiting for bank SMS. ₹200.50 pending.' },
  ])('$case', ({ over, expected }) => {
    expect(pendingText(row({ status: 'pending', ...over }))).toBe(expected);
  });
});

// SPEC.md F4, design `detail`: swipe the hero to the next (down) or previous (up) active wallet, wrapping around.
describe('walletNeighbours', () => {
  const ids = (...list: string[]) => list.map((id) => ({ id }));
  it.each<{ case: string; active: { id: string }[]; id: string; expected: { previous: string | null; next: string | null } }>([
    { case: 'no active wallets', active: [], id: 'food', expected: { previous: null, next: null } },
    { case: 'the only wallet has no neighbours', active: ids('food'), id: 'food', expected: { previous: null, next: null } },
    { case: 'two wallets point at each other', active: ids('food', 'travel'), id: 'food', expected: { previous: 'travel', next: 'travel' } },
    { case: 'middle wallet', active: ids('food', 'travel', 'fun'), id: 'travel', expected: { previous: 'food', next: 'fun' } },
    { case: 'first wraps back to the last', active: ids('food', 'travel', 'fun'), id: 'food', expected: { previous: 'fun', next: 'travel' } },
    { case: 'last wraps on to the first', active: ids('food', 'travel', 'fun'), id: 'fun', expected: { previous: 'travel', next: 'food' } },
    { case: 'an archived wallet is not in the list', active: ids('food', 'travel'), id: 'old', expected: { previous: null, next: null } },
  ])('$case', ({ active, id, expected }) => {
    const result = walletNeighbours(active, id);
    expect({ previous: result.previous?.id ?? null, next: result.next?.id ?? null }).toEqual(expected);
  });
});

// design/README.md wallet tile and hero: share of the monthly amount left.
describe('leftShare', () => {
  it.each<{ case: string; hasLimit: boolean; available: number; monthlyAmount: number; expected: number }>([
    { case: 'no limit is zero', hasLimit: false, available: -5000, monthlyAmount: 0, expected: 0 },
    { case: 'nothing left is zero', hasLimit: true, available: 0, monthlyAmount: 100000, expected: 0 },
    { case: 'negative clamps to zero', hasLimit: true, available: -1, monthlyAmount: 100000, expected: 0 },
    { case: 'exactly the monthly amount is one', hasLimit: true, available: 100000, monthlyAmount: 100000, expected: 1 },
    { case: 'a quarter left', hasLimit: true, available: 25000, monthlyAmount: 100000, expected: 0.25 },
  ])('$case', ({ hasLimit, available, monthlyAmount, expected }) => {
    expect(leftShare({ hasLimit, available, monthlyAmount })).toBe(expected);
  });
});

// design `activity`: the count line above the list.
describe('entryCountLabel', () => {
  it.each<{ case: string; count: number; hasMore: boolean; expected: string }>([
    { case: 'zero', count: 0, hasMore: false, expected: '0 entries' },
    { case: 'one', count: 1, hasMore: false, expected: '1 entry' },
    { case: 'many', count: 12, hasMore: false, expected: '12 entries' },
    { case: 'a full page with more to load', count: 50, hasMore: true, expected: '50+ entries' },
  ])('$case', ({ count, hasMore, expected }) => {
    expect(entryCountLabel(count, hasMore)).toBe(expected);
  });
});

// SPEC.md F4 date range: This month (default), Last month, Last 3 months, Custom.
describe('dateRangeLabel', () => {
  it.each<{ case: string; range: Parameters<typeof dateRangeLabel>[0]; expected: string }>([
    { case: 'this month', range: { preset: 'this-month' }, expected: 'This month' },
    { case: 'last month', range: { preset: 'last-month' }, expected: 'Last month' },
    { case: 'last 3 months', range: { preset: 'last-3-months' }, expected: 'Last 3 months' },
    { case: 'custom range', range: { preset: 'custom', from: '2026-11-10', to: '2026-11-20' }, expected: '10 – 20 Nov' },
    { case: 'custom single day', range: { preset: 'custom', from: '2026-11-10', to: '2026-11-10' }, expected: '10 Nov' },
  ])('$case', ({ range, expected }) => {
    expect(dateRangeLabel(range)).toBe(expected);
  });
});

// SPEC.md F4: summary for the filtered range, total in and total out.
describe('flowSummary', () => {
  it.each<{ case: string; totals: { in: number; out: number }; expected: string }>([
    { case: 'empty range', totals: { in: 0, out: 0 }, expected: 'In ₹0. Out ₹0.' },
    { case: 'in and out', totals: { in: 100000, out: 36050 }, expected: 'In ₹1,000. Out ₹360.50.' },
  ])('$case', ({ totals, expected }) => {
    expect(flowSummary(totals)).toBe(expected);
  });
});

// SPEC.md F4: paged list grouped by day, with loading, error and load-more states.
describe('entryListState', () => {
  const ready = (over: Partial<Extract<EntriesState, { status: 'ready' }>> = {}): EntriesState => ({
    status: 'ready', items: [], totals: { in: 0, out: 0 }, hasMore: false, loadingMore: false, loadMoreError: null, ...over,
  });
  const toGroups = (items: EntryRow[]) => groupByDay(items.map((e) => entryRowView(e, { style: 'initials' })), '2026-11-26');
  it.each<{ case: string; entries: EntriesState; expected: unknown }>([
    { case: 'loading', entries: { status: 'loading' }, expected: { status: 'loading' } },
    { case: 'error', entries: { status: 'error', error: new Error('db') }, expected: { status: 'error' } },
    {
      case: 'empty range',
      entries: ready(),
      expected: { status: 'ready', groups: [], count: 0, hasMore: false, loadingMore: false, loadMoreFailed: false, summary: 'In ₹0. Out ₹0.' },
    },
    {
      case: 'rows with more pages and a failed load-more',
      entries: ready({ items: [row({ occurredAt: '2026-11-26T04:54:00.000Z' }), row({ occurredAt: '2026-11-25T04:54:00.000Z' })], totals: { in: 0, out: 2000 }, hasMore: true, loadMoreError: new Error('db') }),
      expected: { status: 'ready', count: 2, hasMore: true, loadingMore: false, loadMoreFailed: true, summary: 'In ₹0. Out ₹20.' },
    },
  ])('$case', ({ entries, expected }) => {
    expect(entryListState(entries, toGroups)).toMatchObject(expected as object);
  });

  it('groups the loaded rows by day', () => {
    const state = entryListState(ready({ items: [row({ occurredAt: '2026-11-26T04:54:00.000Z' }), row({ occurredAt: '2026-11-25T04:54:00.000Z' })] }), toGroups);
    expect(state.status === 'ready' && state.groups.map((g) => g.label)).toEqual(['Today', 'Yesterday']);
  });
});

const foodWallet: Wallet = {
  id: 'food', name: 'Food', icon: '🍜', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 100000, unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null,
};
const detail = (over: Partial<Entry>) => {
  const r = row(over);
  return { entry: r, wallet: foodWallet, actions: { canCancel: false, canMarkPaid: false, canRefund: false, canMove: false, canDelete: false } };
};

// SPEC.md F5 and section 5 outcomes: the verification line on the entry sheet.
describe('verifyLine', () => {
  it.each<{ case: string; over: Partial<Entry>; expected: ReturnType<typeof verifyLine> }>([
    { case: 'pending waits for the SMS', over: { status: 'pending', verification: null, source: 'qr' }, expected: { text: 'Waiting for bank SMS', tone: 'warning' } },
    { case: 'SMS match is verified', over: { verification: 'sms', source: 'qr' }, expected: { text: 'Verified by bank SMS', tone: 'success' } },
    { case: 'bank email match is verified', over: { verification: 'email', source: 'qr', smsId: 'e-mb1-m1' }, expected: { text: 'Verified by bank email', tone: 'success' } },
    { case: 'an expected subscription charge says why bapp added it', over: { verification: 'auto', source: 'subscription' }, expected: { text: 'Not verified. bapp added this charge because no debit came within 3 days.', tone: 'warning' } },
    { case: 'auto confirm is not verified', over: { verification: 'auto', source: 'qr' }, expected: { text: 'Not verified. No bank SMS came within 30 minutes.', tone: 'warning' } },
    { case: 'manual has none', over: { verification: 'manual', source: 'manual' }, expected: null },
    { case: 'payment you marked as paid says so', over: { verification: 'manual', source: 'qr' }, expected: { text: 'Marked as paid by you', tone: 'muted' } },
    { case: 'credit has none', over: { kind: 'credit', verification: null, source: 'cycle' }, expected: null },
    { case: 'cancelled has none', over: { status: 'cancelled', verification: 'sms', source: 'qr' }, expected: null },
    // Story 30: the app comes from the notification signal id.
    { case: 'a GPay notification verified it', over: { verification: 'notification', source: 'qr', smsId: 'n-gpay-1' }, expected: { text: 'Verified by GPay notification', tone: 'success' } },
    { case: 'a notification from an unknown app', over: { verification: 'notification', source: 'qr', smsId: 'x' }, expected: { text: 'Verified by a UPI app notification', tone: 'success' } },
  ])('$case', ({ over, expected }) => {
    expect(verifyLine(detail(over))).toEqual(expected);
  });
});

// SPEC.md F5: amount, merchant and UPI ID, wallet, time, status, verification, UPI reference.
describe('entryDetailView', () => {
  it.each<{ case: string; over: Partial<Entry>; expected: Partial<ReturnType<typeof entryDetailView>> }>([
    {
      case: 'SMS-confirmed payment',
      over: { amount: 20000, source: 'qr', verification: 'sms', merchantName: 'Sharma Tea Stall', merchantUpiId: 'sharma@ybl', upiRef: '602411873392', note: 'chai', occurredAt: '2026-11-26T04:54:00.000Z' },
      expected: { amountLabel: '₹200', isIn: false, struck: false, title: 'Sharma Tea Stall', subtitle: 'sharma@ybl', time: '10:24 am, 26 Nov', tag: 'verified', upiRef: '6024 1187 3392', note: 'chai', statusText: undefined },
    },
    { case: 'credit is money in', over: { kind: 'credit', amount: 100000, source: 'cycle', verification: null }, expected: { amountLabel: '+₹1,000', isIn: true, subtitle: 'Added on the 1st', statusText: 'Credited', tag: undefined } },
    { case: 'manual debit with no tag shows Paid', over: { amount: 12000, note: 'Coffee' }, expected: { amountLabel: '₹120', statusText: 'Paid', tag: undefined } },
    { case: 'expire', over: { kind: 'expire', amount: 3000, source: 'cycle', verification: null }, expected: { amountLabel: '₹30', subtitle: 'Unused money at month end' } },
    { case: 'manual note is the title, not repeated', over: { note: 'Coffee', source: 'manual' }, expected: { title: 'Coffee', subtitle: 'Added by hand', note: null, verify: null } },
    { case: 'assigned bank debit', over: { source: 'sms', verification: 'sms' }, expected: { subtitle: 'From a bank SMS' } },
    { case: 'debit from a bank email', over: { source: 'email', verification: 'email', merchantUpiId: null }, expected: { subtitle: 'From a bank email' } },
    { case: 'story 30: an entry made from a GPay notification', over: { source: 'notification', verification: 'notification', smsId: 'n-gpay-1' }, expected: { subtitle: 'From GPay notification' } },
    { case: 'story 30: from a PhonePe notification, later verified by SMS', over: { source: 'notification', verification: 'sms', smsId: 'n-phonepe-1' }, expected: { subtitle: 'From PhonePe notification', verify: { text: 'Verified by bank SMS', tone: 'success' } } },
    { case: 'a notification entry with a UPI ID shows the UPI ID', over: { source: 'notification', verification: 'notification', smsId: 'n-gpay-1', merchantUpiId: 'tea@ybl' }, expected: { subtitle: 'tea@ybl', verify: { text: 'Verified by GPay notification', tone: 'success' } } },
    { case: 'cancelled is struck', over: { status: 'cancelled', source: 'qr', merchantName: 'Fresh Mart' }, expected: { struck: true, tag: 'cancelled', verify: null } },
    { case: 'no UPI reference', over: { upiRef: null }, expected: { upiRef: null } },
    { case: 'wallet chip', over: {}, expected: { wallet: { emoji: '🍜', name: 'Food', accent: 'lavender' } } },
  ])('$case', ({ over, expected }) => {
    expect(entryDetailView(detail(over))).toMatchObject(expected);
  });
});
