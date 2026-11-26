// Wallet detail (SPEC.md F4, design `detail`, `detail-filter`, `detail-range`, `detail-empty`):
// back and edit circles, the hero card with "Add expense" and the next wallet peeking above it,
// the pending banner, All / Money in / Money out, the date filter and in-out summary, and the
// entries card grouped by day, paged on scroll.
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/button';
import { FilterChip } from '@/components/chips';
import { DateRangeSheet } from '@/components/date-range-sheet';
import { BackIcon, CalendarIcon, PencilIcon } from '@/components/icons';
import { SegmentedControl } from '@/components/segmented-control';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Toast, type ToastMessage } from '@/components/toast';
import { WalletHeroCard } from '@/components/wallet-hero-card';
import { DIRECTION_OPTIONS } from '@/hooks/use-entry-filter';
import { useHaptics } from '@/hooks/use-haptics';
import { useWalletDetail, type WalletHeaderView } from '@/hooks/use-wallet-detail';
import { EntryListItem, ListFooter, toListItems } from '@/screens/activity/entry-list';
import { PendingSlot } from '@/screens/home/pending-slot';
import { useTheme } from '@/theme';

export function WalletDetail({ walletId }: { walletId: string }) {
  const { colors, type, spacing, size } = useTheme();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const detail = useWalletDetail(walletId);
  const { header, filter, entries } = detail;
  const [toast, setToast] = useState<ToastMessage | null>(null);
  // Rows rise on the first load only. After any filter change the list crossfades, even when the
  // filter returns to where it started.
  const [firstKey] = useState(filter.key);
  const [filtered, setFiltered] = useState(false);
  if (!filtered && filter.key !== firstKey) setFiltered(true);
  const rise = !filtered;
  const items = entries.status === 'ready' ? toListItems(entries.groups) : [];

  const back = () => {
    haptics.selection();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const onCancel = async (id: string) => {
    haptics.impact('light');
    if ((await detail.cancelPending.run(id)) === undefined) {
      haptics.notify('error');
      setToast({ id: Date.now(), text: "Couldn't cancel. Try again.", kind: 'error' });
    }
  };

  const title = header.status === 'ready' ? header.view.name : '';

  const top = (
    <View style={{ gap: spacing.cardGap, paddingBottom: spacing.cardGap }}>
      <View style={styles.nav}>
        <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={back} />
        <Text accessibilityRole="header" numberOfLines={1} style={[type.screenTitle, styles.title, { color: colors.text }]}>
          {title}
        </Text>
        {header.status === 'ready' ? (
          <IconButton
            icon={PencilIcon}
            accessibilityLabel={`Edit ${title}`}
            onPress={() => {
              haptics.impact('light');
              router.push({ pathname: '/wallet/[id]/edit', params: { id: walletId } });
            }}
            testID="edit-wallet"
          />
        ) : (
          <View style={{ width: size.iconButton }} />
        )}
      </View>
      {header.status === 'ready' ? (
        <>
          {/* The gap above the banner sits inside its collapsing area, so nothing jumps when it unmounts. */}
          <View>
            <Hero view={header.view} onArchived={() => setToast({ id: Date.now(), text: 'This wallet is archived. Restore it to add expenses.', kind: 'error' })} />
            <PendingSlot pending={detail.pending} onCancel={onCancel} topGap={spacing.cardGap} />
          </View>
          <SegmentedControl accessibilityLabel="Direction" options={DIRECTION_OPTIONS} value={filter.direction} onChange={filter.setDirection} testID="detail-direction" />
          <View style={styles.filterRow}>
            <FilterChip label={filter.rangeLabel} accessibilityLabel={`Date range, ${filter.rangeLabel}`} onPress={filter.openSheet} testID="detail-range" />
            {entries.status === 'ready' ? (
              <Text style={[type.label, styles.summary, { color: colors.textMuted }]} numberOfLines={1} testID="detail-summary">
                {entries.summary}
              </Text>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  );

  const empty =
    header.status === 'loading' ? (
      <LoadingState rows={4} />
    ) : header.status === 'error' ? (
      <ErrorState title="Couldn't load this wallet" line={header.error.message} onRetry={detail.retry} />
    ) : entries.status === 'loading' ? (
      <LoadingState rows={4} />
    ) : entries.status === 'error' ? (
      <ErrorState title="Couldn't load entries" line="Your data is still on this phone." onRetry={detail.retryEntries} />
    ) : (
      <EmptyState title="No entries in this range" line="Try a different month." icon={CalendarIcon} neutralIcon testID="detail-empty" />
    );

  return (
    <View testID="wallet-detail-screen" style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <FlatList
        data={header.status === 'ready' ? items : []}
        keyExtractor={(item) => `${filter.key}|${item.key}`}
        renderItem={({ item }) => (
          <EntryListItem
            item={item}
            rise={rise}
            onPressRow={(row) => {
              haptics.impact('light');
              router.push({ pathname: '/entry/[id]', params: { id: row.id } });
            }}
          />
        )}
        ListHeaderComponent={top}
        ListEmptyComponent={empty}
        ListFooterComponent={entries.status === 'ready' ? <ListFooter loadingMore={entries.loadingMore} failed={entries.loadMoreFailed} onRetry={detail.loadMore} /> : undefined}
        onEndReached={() => {
          if (entries.status === 'ready' && entries.hasMore && !entries.loadMoreFailed) detail.loadMore();
        }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={{ paddingHorizontal: spacing.gutter, paddingTop: insets.top + 8, paddingBottom: insets.bottom + spacing.sectionGap }}
      />
      <DateRangeSheet {...filter.sheet} />
      <Toast toast={toast} onHide={() => setToast(null)} />
    </View>
  );
}

function Hero({ view, onArchived }: { view: WalletHeaderView; onArchived: () => void }) {
  const haptics = useHaptics();
  const next = view.next;
  return (
    <WalletHeroCard
      accent={view.accent}
      amount={view.amount}
      spent={view.spent}
      monthly={view.monthly}
      progress={view.progress}
      noLimit={view.noLimit}
      resetLabel={view.resetLabel}
      actionLabel="Add expense"
      onActionPress={() => {
        if (!view.canAddExpense) {
          haptics.notify('warning');
          onArchived();
          return;
        }
        haptics.impact('light');
        router.push({ pathname: '/expense/new', params: { walletId: view.id } });
      }}
      peek={
        next
          ? {
              emoji: next.emoji,
              name: next.name,
              accent: next.accent,
              amountLabel: next.amountLabel,
              onPress: () => {
                haptics.selection();
                router.replace({ pathname: '/wallet/[id]', params: { id: next.id } });
              },
            }
          : undefined
      }
      testID="wallet-hero"
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, textAlign: 'center' },
  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  summary: { flexShrink: 1 },
});
