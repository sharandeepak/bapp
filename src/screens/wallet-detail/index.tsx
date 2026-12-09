// Wallet detail (SPEC.md F4, design `detail`, `detail-filter`, `detail-range`, `detail-empty`):
// back and edit circles, the hero card with "Add expense" and the next wallet peeking above it,
// the pending banner, All / Credit / Debit, the date filter and in-out summary, and the
// entries card grouped by day, paged on scroll. A vertical swipe on the hero card switches wallets
// in place: down brings the peeking next wallet forward, up goes back to the previous one.
import { router } from 'expo-router';
import { useState } from 'react';
import { scheduleOnRN } from 'react-native-worklets';
import { StyleSheet, View } from 'react-native';
import { FlatList, GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { IconButton } from '@/components/button';
import { FilterChip } from '@/components/chips';
import { DateRangeSheet } from '@/components/date-range-sheet';
import { BackIcon, CalendarIcon, PencilIcon } from '@/components/icons';
import { SegmentedControl } from '@/components/segmented-control';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { Toast, type ToastMessage } from '@/components/toast';
import { WalletHeroCard } from '@/components/wallet-hero-card';
import { DIRECTION_OPTIONS } from '@/hooks/use-entry-filter';
import { useHaptics } from '@/hooks/use-haptics';
import { useWalletDetail, type WalletHeaderView } from '@/hooks/use-wallet-detail';
import { EntryListItem, ListFooter, toListItems } from '@/screens/activity/entry-list';
import { PendingSlot } from '@/screens/home/pending-slot';
import { motion, useLayout, useTheme } from '@/theme';

/** Drag past this, or flick faster than SWIPE_VELOCITY, to switch wallets. */
const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 500;
/** The card follows the finger at this share of the drag. */
const DRAG_FOLLOW = 0.5;

export function WalletDetail({ walletId }: { walletId: string }) {
  const { colors, spacing, size } = useTheme();
  const { gutter, contentMaxWidth } = useLayout();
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
  const scroll = useScrolled();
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

  const onPaid = async (id: string) => {
    if ((await detail.markPaid.run(id)) === undefined) {
      haptics.notify('error');
      setToast({ id: Date.now(), text: "Couldn't mark it as paid. Try again.", kind: 'error' });
      return;
    }
    haptics.notify('success');
  };
  const pendingBusy = detail.markPaid.state.status === 'running' || detail.cancelPending.state.status === 'running';

  const title = header.status === 'ready' ? header.view.name : '';
  const swipe = useWalletSwipe(header.status === 'ready' ? header.view : null);

  const top = (
    <View style={{ gap: spacing.cardGap, paddingBottom: spacing.cardGap }}>
      {header.status === 'ready' ? (
        <>
          {/* The gap above the banner sits inside its collapsing area, so nothing jumps when it unmounts. */}
          <View>
            <Hero view={header.view} swipe={swipe} onArchived={() => setToast({ id: Date.now(), text: 'This wallet is archived. Restore it to add expenses.', kind: 'error' })} />
            <PendingSlot pending={detail.pending} onCancel={onCancel} onPaid={onPaid} busy={pendingBusy} topGap={spacing.cardGap} />
          </View>
          <SegmentedControl accessibilityLabel="Direction" options={DIRECTION_OPTIONS} value={filter.direction} onChange={filter.setDirection} testID="detail-direction" />
          <View style={styles.filterRow}>
            <FilterChip label={filter.rangeLabel} accessibilityLabel={`Date range, ${filter.rangeLabel}`} onPress={filter.openSheet} testID="detail-range" />
            {entries.status === 'ready' ? (
              <AppText variant="label" style={[styles.summary, { color: colors.textMuted }]} numberOfLines={1} testID="detail-summary">
                {entries.summary}
              </AppText>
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
    <GestureHandlerRootView testID="wallet-detail-screen" style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <StickyHeader scrolled={scroll.scrolled} style={[styles.nav, styles.column, { maxWidth: contentMaxWidth ?? undefined, paddingHorizontal: gutter, paddingTop: 8, paddingBottom: spacing.cardGap }]}>
        <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={back} />
        <AppText variant="screenTitle" accessibilityRole="header" numberOfLines={1} style={[styles.title, { color: colors.text }]}>
          {title}
        </AppText>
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
      </StickyHeader>
      <FlatList
        {...scroll.scrollProps}
        // A vertical drag that starts on the hero card switches wallets instead of scrolling.
        requireToFail={swipe.gesture}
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
        contentContainerStyle={[styles.column, { maxWidth: contentMaxWidth ?? undefined, paddingHorizontal: gutter, paddingBottom: insets.bottom + spacing.sectionGap }]}
      />
      <DateRangeSheet {...filter.sheet} />
      <Toast toast={toast} onHide={() => setToast(null)} />
    </GestureHandlerRootView>
  );
}

/** Opens another wallet in this screen, without a push, so the swipe reads as a card change. */
function showWallet(id: string) {
  router.setParams({ id });
}

/**
 * The hero card's vertical swipe. The card follows the finger at half the drag and springs back;
 * past SWIPE_DISTANCE or on a fast flick it switches wallets with a selection haptic. Horizontal
 * drags fail the gesture so the back swipe and the list keep working.
 */
function useWalletSwipe(view: WalletHeaderView | null) {
  const { reduceMotion } = useTheme();
  const haptics = useHaptics();
  const offset = useSharedValue(0);
  const nextId = view?.next?.id ?? null;
  const previousId = view?.previousId ?? null;

  const switchTo = (direction: 'next' | 'previous') => {
    const id = direction === 'next' ? nextId : previousId;
    if (!id) return;
    haptics.selection();
    showWallet(id);
  };

  const gesture = usePanGesture({
    enabled: nextId !== null || previousId !== null,
    activeOffsetY: [-12, 12],
    failOffsetX: [-16, 16],
    onUpdate: (event) => {
      'worklet';
      offset.set(event.translationY * DRAG_FOLLOW);
    },
    onDeactivate: (event) => {
      'worklet';
      offset.set(reduceMotion ? withTiming(0, motion.reducedFade) : withSpring(0, motion.spring.snappy));
      // A cancelled drag (another gesture or the system took the touch) only settles back.
      if (event.canceled) return;
      const down = event.translationY > SWIPE_DISTANCE || event.velocityY > SWIPE_VELOCITY;
      const up = event.translationY < -SWIPE_DISTANCE || event.velocityY < -SWIPE_VELOCITY;
      if (down) scheduleOnRN(switchTo, 'next');
      else if (up) scheduleOnRN(switchTo, 'previous');
    },
  });

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));
  return { gesture, style };
}

function Hero({ view, swipe, onArchived }: { view: WalletHeaderView; swipe: ReturnType<typeof useWalletSwipe>; onArchived: () => void }) {
  const haptics = useHaptics();
  const next = view.next;
  return (
    <GestureDetector gesture={swipe.gesture}>
      {/* No swipe hint for screen readers: TalkBack and VoiceOver keep vertical swipes for
          themselves, so they reach the next wallet through the peeking layer's button. */}
      <Animated.View style={swipe.style}>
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
                    showWallet(next.id);
                  },
                }
              : undefined
          }
          testID="wallet-hero"
        />
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  /** Centred content column, capped at `useLayout().contentMaxWidth` on wide windows. */
  column: { width: '100%', alignSelf: 'center' },
  title: { flex: 1, textAlign: 'center' },
  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  summary: { flexShrink: 1 },
});
