import { dayKeyOf, nextPeriodKey, periodKeyOf, periodStart } from '@/lib/period';
import { shortDateOf } from '@/lib/labels';
import type { HeroCardView } from '@/lib/wallet-deck';
import type { WalletView } from '@/services/wallet-service';
import type { WalletColorKey } from '@/types/ledger';

import { entryListState, entryRowView, groupByDay, leftShare, money, pendingText, walletNeighbours } from './entry-view';
import { useAction } from './use-action';
import { useEntries, usePendingEntries } from './use-entries';
import { useEntryFilter } from './use-entry-filter';
import { useServices } from './use-services';
import { useWallet, useWalletList } from './use-wallets';

export type WalletHeaderView = HeroCardView & {
  accent: WalletColorKey;
  isSystem: boolean;
  /** False for an archived wallet: the service refuses new expenses there. */
  canAddExpense: boolean;
  /** The previous active wallet's hero card, for a swipe up. Wraps around. */
  previous: HeroCardView | null;
  /** The next active wallet's hero card, peeking behind this one. */
  next: HeroCardView | null;
};

function heroCard(w: WalletView, resetLabel: string): HeroCardView {
  return {
    id: w.id,
    name: w.name,
    emoji: w.icon,
    accent: w.colorKey,
    amount: w.hasLimit ? w.available : w.spentThisPeriod,
    spent: w.spentThisPeriod,
    monthly: w.monthlyAmount,
    progress: leftShare(w),
    noLimit: !w.hasLimit,
    resetLabel,
    amountLabel: w.hasLimit ? `${money(w.available)} left` : `${money(w.spentThisPeriod)} spent`,
  };
}

/**
 * Wallet detail (SPEC.md F4, design `detail`): the hero, the pending banner for this wallet, the
 * filter bar and its entries grouped by day, 50 a page. Re-reads after any write.
 */
export function useWalletDetail(walletId: string) {
  const wallet = useWallet(walletId);
  const list = useWalletList();
  const { ledger } = useServices();
  // Resolves true on success: the ledger write itself resolves void.
  const cancelPending = useAction(async (id: string) => (await ledger.cancelPending(id), true as const));
  const markPaid = useAction(async (id: string) => (await ledger.markPaid(id), true as const));
  const pending = usePendingEntries(walletId);
  const filter = useEntryFilter();
  const entries = useEntries({ walletId, direction: filter.direction, range: filter.range });

  const retry = () => {
    wallet.retry();
    list.retry();
    pending.retry();
    entries.retry();
  };

  const now = new Date().toISOString();
  let header: { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; view: WalletHeaderView } = { status: 'loading' };
  if (wallet.state.status === 'error') header = wallet.state;
  // A failed pending read would hide the banner and its Cancel, so it fails the screen with a retry.
  else if (pending.state.status === 'error') header = pending.state;
  else if (wallet.state.status === 'ready') {
    const w = wallet.state.data;
    const active = list.state.status === 'ready' ? list.state.data : [];
    const { previous: previousWallet, next: nextWallet } = walletNeighbours(active, w.id);
    const resetLabel = `Resets ${shortDateOf(periodStart(nextPeriodKey(periodKeyOf(now))))}`;
    header = {
      status: 'ready',
      view: {
        ...heroCard(w, resetLabel),
        isSystem: w.isSystem,
        canAddExpense: w.archivedAt === null,
        previous: previousWallet ? heroCard(previousWallet, resetLabel) : null,
        next: nextWallet ? heroCard(nextWallet, resetLabel) : null,
      },
    };
  }

  const today = dayKeyOf(now);
  const listState = entryListState(entries.state, (items) => groupByDay(items.map((e) => entryRowView(e, { style: 'initials' })), today));
  const oldest = pending.state.status === 'ready' ? pending.state.data[0] : undefined;

  return {
    header,
    pending: oldest ? { id: oldest.id, text: pendingText(oldest) } : null,
    cancelPending,
    markPaid,
    filter,
    entries: listState,
    loadMore: entries.loadMore,
    retryEntries: entries.retry,
    retry,
  };
}
