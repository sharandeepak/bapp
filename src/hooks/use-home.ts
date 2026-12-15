import { greetingFor, monthName, shortDateOf } from '@/lib/labels';
import type { EntryFilter } from '@/services/ledger-service';
import type { WalletColorKey } from '@/types/ledger';
import type { TileStyle } from '@/types/settings';

import { entryRowView, leftShare, money, pendingText, walletTileView, type EntryRowView, type WalletTileView } from './entry-view';
import { useAction } from './use-action';
import { usePendingEntries } from './use-entries';
import { onLedgerChange, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';
import { useSetting } from './use-setting';
import { useWalletOverview } from './use-wallets';

const RECENT_ROWS = 4;
const RECENT_FILTER: EntryFilter = { direction: 'all', range: { preset: 'last-3-months' } };

export type SummarySegmentView = {
  id: string;
  emoji: string;
  name: string;
  accent: WalletColorKey;
  monthly: number;
  left: number;
  progress: number;
  isOverspent: boolean;
};

export type HomeView = {
  /** "Good morning". */
  greeting: string;
  /** "₹2,910 left this month". */
  subtitle: string;
  /** "November". */
  monthLabel: string;
  totalLeft: number;
  totalMonthly: number;
  segments: SummarySegmentView[];
  /** "Resets 1 Dec". */
  resetLabel: string;
  tiles: WalletTileView[];
  tileStyle: TileStyle;
  /** Oldest pending payment, for the banner. */
  pending: { id: string; text: string } | null;
};

export type RecentState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; rows: EntryRowView[] };

/**
 * Home (SPEC.md section 8, design `home` and `home-pending`): greeting, summary ring, wallet
 * tiles in the saved tile style, the pending banner and the 4 newest entries across wallets.
 * Re-reads after any write. `cancelPending.run(id)` cancels the banner's payment; `markPaid.run(id)` confirms it.
 */
export function useHome() {
  const overview = useWalletOverview();
  const { ledger } = useServices();
  // Resolves true on success: the ledger write itself resolves void.
  const cancelPending = useAction(async (id: string) => (await ledger.cancelPending(id), true as const));
  const markPaid = useAction(async (id: string) => (await ledger.markPaid(id), true as const));
  const pending = usePendingEntries();
  // Only the newest rows: no load-more state and no in and out totals, which Home never shows.
  const recent = useServiceQuery('recent', (s) => s.ledger.listEntries(RECENT_FILTER).then((page) => page.items.slice(0, RECENT_ROWS)), { events: onLedgerChange });
  const tileStyle = useSetting('tileStyle');

  const retry = () => {
    overview.retry();
    pending.retry();
    recent.retry();
  };

  const now = new Date().toISOString();
  let state: { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; view: HomeView } = { status: 'loading' };
  if (overview.state.status === 'error') state = overview.state;
  // A failed pending read would hide the banner and its Cancel, so it fails the screen with a retry.
  else if (pending.state.status === 'error') state = pending.state;
  else if (overview.state.status === 'ready') {
    const data = overview.state.data;
    const oldest = pending.state.status === 'ready' ? pending.state.data[0] : undefined;
    state = {
      status: 'ready',
      view: {
        greeting: greetingFor(now),
        subtitle: `${money(data.totalLeft)} left this month`,
        monthLabel: monthName(data.periodKey),
        totalLeft: data.totalLeft,
        totalMonthly: data.totalMonthly,
        segments: data.wallets
          .filter((w) => w.hasLimit)
          .map((w) => ({ id: w.id, emoji: w.icon, name: w.name, accent: w.colorKey, monthly: w.monthlyAmount, left: w.available, progress: leftShare(w), isOverspent: w.isOverspent })),
        resetLabel: `Resets ${shortDateOf(data.nextCreditAt)}`,
        tiles: data.wallets.map(walletTileView),
        tileStyle: tileStyle.state.status === 'ready' ? tileStyle.state.data : 'soft',
        pending: oldest ? { id: oldest.id, text: pendingText(oldest) } : null,
      },
    };
  }

  let recentState: RecentState = { status: 'loading' };
  if (recent.state.status === 'error') recentState = { status: 'error' };
  else if (recent.state.status === 'ready') {
    const emojis = new Map(overview.state.status === 'ready' ? overview.state.data.wallets.map((w) => [w.id, w.icon]) : []);
    const emojiOf = (id: string) => emojis.get(id);
    recentState = { status: 'ready', rows: recent.state.data.map((e) => entryRowView(e, { style: 'walletEmoji', emojiOf })) };
  }

  return { state, recent: recentState, retry, retryRecent: recent.retry, cancelPending, markPaid };
}
