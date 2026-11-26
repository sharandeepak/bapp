import { useState } from 'react';

import { dayKeyOf } from '@/lib/period';
import type { WalletColorKey } from '@/types/ledger';

import { entryCountLabel, entryListState, entryRowView, groupByDay } from './entry-view';
import { useEntries } from './use-entries';
import { useEntryFilter } from './use-entry-filter';
import { useHaptics } from './use-haptics';
import { useWalletList } from './use-wallets';

export type WalletChipView = { id: string; emoji: string; name: string; accent: WalletColorKey };

/**
 * Activity tab (design `activity`, `activity-wallet`): every entry across wallets, or one
 * wallet's, with the shared direction and date filter, 50 a page. Archived wallets' entries
 * still show under "All wallets".
 */
export function useActivity() {
  const haptics = useHaptics();
  const wallets = useWalletList({ includeArchived: true });
  const filter = useEntryFilter();
  const [walletId, setWalletId] = useState<string | undefined>(undefined);
  const entries = useEntries({ walletId, direction: filter.direction, range: filter.range });

  const selectWallet = (id: string | undefined) => {
    if (id === walletId) return;
    haptics.selection();
    setWalletId(id);
  };

  const all = wallets.state.status === 'ready' ? wallets.state.data : [];
  const emojis = new Map(all.map((w) => [w.id, w.icon]));
  const today = dayKeyOf(new Date().toISOString());
  const list = entryListState(entries.state, (items) => groupByDay(items.map((e) => entryRowView(e, { style: 'walletEmoji', emojiOf: (id) => emojis.get(id) })), today));

  return {
    chips: all.filter((w) => w.archivedAt === null).map((w): WalletChipView => ({ id: w.id, emoji: w.icon, name: w.name, accent: w.colorKey })),
    /** The wallet list failed: chips are missing and rows lose their emoji. `retry` reloads it. */
    walletsFailed: wallets.state.status === 'error',
    walletId,
    selectWallet,
    filter,
    entries: list,
    countLabel: list.status === 'ready' ? entryCountLabel(list.count, list.hasMore) : '',
    /** Changes with every filter, to key the list crossfade. */
    listKey: `${walletId ?? '*'}:${filter.key}`,
    loadMore: entries.loadMore,
    retry: () => {
      wallets.retry();
      entries.retry();
    },
  };
}
