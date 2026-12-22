// Pure mappers from service results to what the Home, Activity, wallet and entry screens show:
// row titles, leading circles, one status tag, day groups and wallet tile flags. Labels come from
// src/lib so the screens stay render-only (.claude/rules/ui.md).
import { formatINR } from '@/lib/money';
import { dayKeyOf } from '@/lib/period';
import { dayHeading, rangeLabel, spaceDigits, timeMeta } from '@/lib/labels';
import type { DateRange, EntryDetail, EntryRow, EntryTag } from '@/services/ledger-service';
import { appOfSignal } from '@/services/notification-parse';
import { UPI_APP_NAMES } from '@/services/payment-service';
import type { WalletView } from '@/services/wallet-service';
import type { Paise, WalletColorKey } from '@/types/ledger';

import type { EntriesState } from './use-entries';

/** Same shape as the EntryRow component's `leading` prop. */
export type RowLeading = { kind: 'emoji'; emoji: string } | { kind: 'initials'; initials: string } | { kind: 'moneyIn' };
/** Same names as the EntryRow component's `tag` prop. */
export type RowTag = 'pending' | 'notVerified' | 'verified' | 'cancelled' | 'overspend';

export type EntryRowView = {
  id: string;
  walletId: string;
  /** Local day "2026-11-26", for grouping. */
  dayKey: string;
  title: string;
  /** "10:24 am, 26 Nov". */
  meta: string;
  /** Always positive; `direction` says which way. */
  amount: Paise;
  direction: 'in' | 'out';
  tag?: RowTag;
  leading: RowLeading;
};

export type DayGroup = { key: string; label: string; rows: EntryRowView[] };

/** Wallet detail shows merchant initials; Home and Activity show the wallet's emoji. */
export type LeadingStyle = { style: 'initials' } | { style: 'walletEmoji'; emojiOf: (walletId: string) => string | undefined };

/** "−₹60" with the design's minus sign (U+2212). */
export const money = (paise: Paise) => formatINR(paise).replace('-', '−');

/** SPEC.md F4 row title: the merchant, else the note, else what the entry is. */
export function entryTitle(entry: EntryRow): string {
  if (entry.merchantName) return entry.merchantName;
  if (entry.note) return entry.note;
  switch (entry.kind) {
    case 'credit':
      return 'Monthly top-up';
    case 'expire':
      return 'Unused money expired';
    case 'adjust':
      return 'Adjustment';
    case 'debit':
      if (entry.merchantUpiId) return entry.merchantUpiId;
      if (entry.source === 'notification') return 'UPI payment';
      return entry.source === 'manual' ? 'Expense' : 'Bank debit';
  }
}

/** "ST" for "Sharma Tea Stall", "R" for "Rapido". */
export function initialsOf(title: string): string {
  const words = title.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  return words
    .slice(0, 2)
    .map((w) => (w.match(/[\p{L}\p{N}]/u) ?? [''])[0].toUpperCase())
    .join('');
}

/** One tag per row. A cancelled entry shows only Cancelled; Overspend outranks the verification tags. */
export function rowTag(tags: EntryTag[]): RowTag | undefined {
  if (tags.includes('cancelled')) return 'cancelled';
  if (tags.includes('pending')) return 'pending';
  if (tags.includes('overspend')) return 'overspend';
  if (tags.includes('not-verified')) return 'notVerified';
  if (tags.includes('verified')) return 'verified';
  return undefined;
}

export function entryRowView(entry: EntryRow, leading: LeadingStyle): EntryRowView {
  const direction = entry.signedAmount > 0 ? 'in' : 'out';
  const title = entryTitle(entry);
  const emoji = leading.style === 'walletEmoji' ? leading.emojiOf(entry.walletId) : undefined;
  return {
    id: entry.id,
    walletId: entry.walletId,
    dayKey: dayKeyOf(entry.occurredAt),
    title,
    meta: timeMeta(entry.occurredAt),
    amount: Math.abs(entry.signedAmount),
    direction,
    tag: rowTag(entry.tags),
    leading: direction === 'in' ? { kind: 'moneyIn' } : emoji ? { kind: 'emoji', emoji } : { kind: 'initials', initials: initialsOf(title) || '₹' },
  };
}

/** SPEC.md F4: entries grouped by local day, in the order given (newest first). */
export function groupByDay(rows: EntryRowView[], today: string): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last?.key === row.dayKey) last.rows.push(row);
    else groups.push({ key: row.dayKey, label: dayHeading(row.dayKey, today), rows: [row] });
  }
  return groups;
}

export type TileStatus = 'normal' | 'low' | 'overspent' | 'noLimit';

export type WalletTileView = {
  id: string;
  emoji: string;
  name: string;
  colorKey: WalletView['colorKey'];
  /** "9 spends". */
  countLabel: string;
  /** Left, or spent this month for a wallet with no monthly amount. */
  amount: Paise;
  /** Share of the monthly amount left, 0 to 1. */
  progress: number;
  status: TileStatus;
};

/**
 * The wallets before and after `id` in the active list, for the wallet detail swipe (down is next,
 * up is previous). Wraps around. Null when there is no other active wallet or `id` is not active.
 */
export function walletNeighbours<T extends { id: string }>(active: readonly T[], id: string): { previous: T | null; next: T | null } {
  const index = active.findIndex((w) => w.id === id);
  if (active.length < 2 || index < 0) return { previous: null, next: null };
  return { previous: active[(index - 1 + active.length) % active.length] ?? null, next: active[(index + 1) % active.length] ?? null };
}

/** Share of the monthly amount still left, 0 to 1. Zero for a wallet with no monthly amount. */
export function leftShare(wallet: Pick<WalletView, 'hasLimit' | 'available' | 'monthlyAmount'>): number {
  if (!wallet.hasLimit) return 0;
  return Math.max(0, Math.min(1, wallet.available / wallet.monthlyAmount));
}

export function spendsLabel(count: number): string {
  if (count === 0) return 'No spends';
  return count === 1 ? '1 spend' : `${count} spends`;
}

/** design/README.md wallet tile: Low under 25% left, Overspent below zero, no limit for "Other". */
export function walletTileView(wallet: WalletView): WalletTileView {
  const status: TileStatus = !wallet.hasLimit ? 'noLimit' : wallet.isOverspent ? 'overspent' : wallet.isLow ? 'low' : 'normal';
  return {
    id: wallet.id,
    emoji: wallet.icon,
    name: wallet.name,
    colorKey: wallet.colorKey,
    countLabel: spendsLabel(wallet.spendsThisPeriod),
    amount: wallet.hasLimit ? wallet.available : wallet.spentThisPeriod,
    progress: leftShare(wallet),
    status,
  };
}

/** SPEC.md section 5 pending banner: "Waiting for bank SMS. ₹200 to Sharma Tea Stall." */
export function pendingText(entry: EntryRow): string {
  const to = entry.merchantName ?? entry.merchantUpiId;
  return to ? `Waiting for bank SMS. ${money(entry.amount)} to ${to}.` : `Waiting for bank SMS. ${money(entry.amount)} pending.`;
}

/** "12 entries"; "50+ entries" while more pages remain. */
export function entryCountLabel(count: number, hasMore: boolean): string {
  if (hasMore) return `${count}+ entries`;
  return count === 1 ? '1 entry' : `${count} entries`;
}

const PRESET_LABEL: Record<Exclude<DateRange['preset'], 'custom'>, string> = {
  'this-month': 'This month',
  'last-month': 'Last month',
  'last-3-months': 'Last 3 months',
};

/** "This month", "Last 3 months" or "10 – 20 Nov". */
export function dateRangeLabel(range: DateRange): string {
  return range.preset === 'custom' ? rangeLabel(range.from, range.to) : PRESET_LABEL[range.preset];
}

export type EntryListState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; groups: DayGroup[]; count: number; hasMore: boolean; loadingMore: boolean; loadMoreFailed: boolean; summary: string };

/** "In ₹1,000. Out ₹360." */
export const flowSummary = (totals: { in: number; out: number }) => `In ${money(totals.in)}. Out ${money(totals.out)}.`;

/** Shared by Wallet detail and Activity: groups the loaded page by day and sums the range. */
export function entryListState(entries: EntriesState, rows: (items: Extract<typeof entries, { status: 'ready' }>['items']) => DayGroup[]): EntryListState {
  if (entries.status === 'loading') return entries;
  if (entries.status === 'error') return { status: 'error' };
  return {
    status: 'ready',
    groups: rows(entries.items),
    count: entries.items.length,
    hasMore: entries.hasMore,
    loadingMore: entries.loadingMore,
    loadMoreFailed: entries.loadMoreError !== null,
    summary: flowSummary(entries.totals),
  };
}

export type VerifyLine = { text: string; tone: 'success' | 'warning' | 'muted' };

export type EntryDetailView = {
  /** "₹200", or "+₹1,000" for money in. */
  amountLabel: string;
  isIn: boolean;
  struck: boolean;
  title: string;
  /** UPI ID, or what made the entry ("Added by hand"). */
  subtitle: string;
  wallet: { emoji: string; name: string; accent: WalletColorKey };
  /** "10:24 am, 26 Nov". */
  time: string;
  tag?: RowTag;
  /** Shown instead of a tag: "Credited" for money in, "Paid" for a debit with no tag. */
  statusText?: string;
  verify: VerifyLine | null;
  /** "6024 1187 3392". */
  upiRef: string | null;
  note: string | null;
  actions: EntryDetail['actions'];
};

/** Story 30: "GPay" for an entry a GPay notification made or verified; "a UPI app" when the id does not say. */
function notificationApp(smsId: string | null): string {
  const app = appOfSignal(smsId);
  return app ? UPI_APP_NAMES[app] : 'a UPI app';
}

function subtitleOf(detail: EntryDetail): string {
  const e = detail.entry;
  if (e.merchantUpiId) return e.merchantUpiId;
  if (e.kind === 'credit') return 'Added on the 1st';
  if (e.kind === 'expire') return 'Unused money at month end';
  if (e.source === 'manual') return 'Added by hand';
  if (e.source === 'sms') return 'From a bank SMS';
  if (e.source === 'email') return 'From a bank email';
  if (e.source === 'notification') return `From ${notificationApp(e.smsId)} notification`;
  if (e.source === 'subscription') return 'Expected subscription charge';
  return '';
}

/** SPEC.md F5 verification line. An expense added by hand has none: its subtitle already says "Added by hand". */
export function verifyLine(detail: EntryDetail): VerifyLine | null {
  const e = detail.entry;
  if (e.status === 'cancelled') return null;
  if (e.status === 'pending') return { text: 'Waiting for bank SMS', tone: 'warning' };
  if (e.verification === 'sms') return { text: 'Verified by bank SMS', tone: 'success' };
  if (e.verification === 'email') return { text: 'Verified by bank email', tone: 'success' };
  if (e.verification === 'notification') return { text: `Verified by ${notificationApp(e.smsId)} notification`, tone: 'success' };
  if (e.verification === 'auto' && e.source === 'subscription') return { text: 'Not verified. bapp added this charge because no debit came within 3 days.', tone: 'warning' };
  if (e.verification === 'auto') return { text: 'Not verified. No bank SMS came within 30 minutes.', tone: 'warning' };
  if (e.verification === 'manual' && e.source !== 'manual') return { text: 'Marked as paid by you', tone: 'muted' };
  return null;
}

export function entryDetailView(detail: EntryDetail): EntryDetailView {
  const e = detail.entry;
  const isIn = e.signedAmount > 0;
  const amount = money(Math.abs(e.signedAmount));
  return {
    amountLabel: isIn ? `+${amount}` : amount,
    isIn,
    struck: e.status === 'cancelled',
    title: entryTitle(e),
    subtitle: subtitleOf(detail),
    wallet: { emoji: detail.wallet.icon, name: detail.wallet.name, accent: detail.wallet.colorKey },
    time: timeMeta(e.occurredAt),
    tag: rowTag(e.tags),
    statusText: isIn ? 'Credited' : rowTag(e.tags) ? undefined : 'Paid',
    verify: verifyLine(detail),
    upiRef: e.upiRef ? spaceDigits(e.upiRef) : null,
    note: e.merchantName && e.note ? e.note : null,
    actions: detail.actions,
  };
}
