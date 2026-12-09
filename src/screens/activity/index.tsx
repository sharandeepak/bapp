// Activity tab (design `activity`, `activity-wallet`, `activity-filter`): every entry across
// wallets with direction segments, the date filter, a wallet chip row and day-grouped rows, paged.
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { SecondaryPill } from '@/components/button';
import { CountChip, FilterChip, WalletChip } from '@/components/chips';
import { DateRangeSheet } from '@/components/date-range-sheet';
import { ListIcon } from '@/components/icons';
import { SegmentedControl } from '@/components/segmented-control';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { useActivity } from '@/hooks/use-activity';
import { DIRECTION_OPTIONS } from '@/hooks/use-entry-filter';
import { useHaptics } from '@/hooks/use-haptics';
import { navClearance, useLayout, useTheme } from '@/theme';

import { EntryListItem, ListFooter, toListItems } from './entry-list';

export function Activity() {
  const { colors, spacing } = useTheme();
  const { gutter, contentMaxWidth } = useLayout();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const activity = useActivity();
  const { filter, entries } = activity;
  // Rows rise on the first load only. After any filter change the list crossfades, even when the
  // filter returns to where it started.
  const [firstKey] = useState(activity.listKey);
  const [filtered, setFiltered] = useState(false);
  if (!filtered && activity.listKey !== firstKey) setFiltered(true);
  const rise = !filtered;
  const items = entries.status === 'ready' ? toListItems(entries.groups) : [];
  const scroll = useScrolled();

  const header = (
    <View style={{ gap: spacing.cardGap, paddingBottom: spacing.cardGap }}>
      <View style={styles.filterRow}>
        <FilterChip label={filter.rangeLabel} accessibilityLabel={`Date range, ${filter.rangeLabel}`} onPress={filter.openSheet} testID="activity-range" />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={{ marginHorizontal: -gutter }}>
        <View style={{ width: gutter - 8 }} />
        <WalletChip name="All wallets" selected={activity.walletId === undefined} onPress={() => activity.selectWallet(undefined)} />
        {activity.walletsFailed ? <SecondaryPill label="Couldn't load wallets. Try again" onPress={activity.retry} /> : null}
        {activity.chips.map((chip) => (
          <WalletChip key={chip.id} emoji={chip.emoji} name={chip.name} accent={chip.accent} selected={activity.walletId === chip.id} onPress={() => activity.selectWallet(chip.id)} />
        ))}
        <View style={{ width: gutter - 8 }} />
      </ScrollView>
      {entries.status === 'ready' && entries.count > 0 ? (
        <View style={styles.summaryRow}>
          <CountChip label={activity.countLabel} />
          <AppText variant="label" style={[styles.summary, { color: colors.textMuted }]} testID="activity-summary">
            {entries.summary}
          </AppText>
        </View>
      ) : null}
    </View>
  );

  return (
    <View testID="activity-screen" style={[styles.fill, { backgroundColor: colors.canvas }]}>
      {/* Title and direction stay put. Date range and wallet chips scroll with the list. */}
      <StickyHeader scrolled={scroll.scrolled} style={[styles.column, { maxWidth: contentMaxWidth ?? undefined, paddingHorizontal: gutter, paddingTop: 8, paddingBottom: spacing.cardGap, gap: spacing.cardGap }]}>
        <AppText variant="screenTitle" accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Activity
        </AppText>
        <SegmentedControl accessibilityLabel="Direction" options={DIRECTION_OPTIONS} value={filter.direction} onChange={filter.setDirection} testID="activity-direction" />
      </StickyHeader>
      <FlatList
        {...scroll.scrollProps}
        data={items}
        keyExtractor={(item) => `${activity.listKey}|${item.key}`}
        renderItem={({ item }) => (
          <EntryListItem
            item={item}
            rise={rise}
            notch={false}
            onPressRow={(row) => {
              haptics.impact('light');
              router.push({ pathname: '/entry/[id]', params: { id: row.id } });
            }}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={
          entries.status === 'loading' ? (
            <LoadingState rows={5} />
          ) : entries.status === 'error' ? (
            <ErrorState title="Couldn't load entries" line="Your data is still on this phone." onRetry={activity.retry} />
          ) : (
            <EmptyState title="No entries match" line="Try another wallet or date range." icon={ListIcon} neutralIcon testID="activity-empty" />
          )
        }
        ListFooterComponent={entries.status === 'ready' ? <ListFooter loadingMore={entries.loadingMore} failed={entries.loadMoreFailed} onRetry={activity.loadMore} /> : undefined}
        onEndReached={() => {
          if (entries.status === 'ready' && entries.hasMore && !entries.loadMoreFailed) activity.loadMore();
        }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={[styles.column, { maxWidth: contentMaxWidth ?? undefined, paddingHorizontal: gutter, paddingBottom: insets.bottom + navClearance }]}
      />
      <DateRangeSheet {...filter.sheet} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  /** Centred content column, capped at `useLayout().contentMaxWidth` on wide windows. */
  column: { width: '100%', alignSelf: 'center' },
  title: { textAlign: 'center', paddingVertical: 11 },
  filterRow: { flexDirection: 'row', alignItems: 'center' },
  chips: { gap: 8, alignItems: 'center' },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  summary: { flexShrink: 1, textAlign: 'right' },
});
