import { dayKeyOf, nextPeriodKey, periodKeyOf, periodStart } from '@/lib/period';
import { shortDateOf } from '@/lib/labels';
import type { WalletColorKey } from '@/types/ledger';

import { entryListState, entryRowView, groupByDay, leftShare, money, pendingText, walletNeighbours } from './entry-view';
import { useAction } from './use-action';
import { useEntries, usePendingEntries } from './use-entries';
import { useEntryFilter } from './use-entry-filter';
import { useServices } from './use-services';
import { useWallet, useWalletList } from './use-wallets';

export type WalletHeaderView = {
  id: string;
  name: string;
  emoji: string;
  accent: WalletColorKey;
  isSystem: boolean;
  /** False for an archived wallet: the service refuses new expenses there. */
  canAddExpense: boolean;
  /** Left, or spent this month for a wallet with no monthly amount. */
  amount: number;
  spent: number;
  monthly: number;
  /** Share left, 0 to 1. */
  progress: number;
  noLimit: boolean;
  /** "Resets 1 Dec". */
  resetLabel: string;
  /** The previous active wallet's id, for a swipe up on the hero card. Wraps around. */
  previousId: string | null;
  /** The next active wallet, shown on the peeking layer. */
  next: { id: string; emoji: string; name: string; accent: WalletColorKey; amountLabel: string } | null;
};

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
    header = {
      status: 'ready',
      view: {
        id: w.id,
        name: w.name,
        emoji: w.icon,
        accent: w.colorKey,
        isSystem: w.isSystem,
        canAddExpense: w.archivedAt === null,
        amount: w.hasLimit ? w.available : w.spentThisPeriod,
        spent: w.spentThisPeriod,
        monthly: w.monthlyAmount,
        progress: leftShare(w),
        noLimit: !w.hasLimit,
        resetLabel: `Resets ${shortDateOf(periodStart(nextPeriodKey(periodKeyOf(now))))}`,
        previousId: previousWallet?.id ?? null,
        next: nextWallet
          ? {
              id: nextWallet.id,
              emoji: nextWallet.icon,
              name: nextWallet.name,
              accent: nextWallet.colorKey,
              amountLabel: nextWallet.hasLimit ? `${money(nextWallet.available)} left` : `${money(nextWallet.spentThisPeriod)} spent`,
            }
          : null,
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
