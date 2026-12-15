// Wallet detail (SPEC.md F4, design `detail`, `detail-filter`, `detail-range`, `detail-empty`):
// back and edit circles, the hero deck with "Add expense" and the next wallet peeking above it,
// the pending banner, All / Credit / Debit, the date filter and in-out summary, and the
// entries card grouped by day, paged on scroll. A vertical swipe on the hero deck switches wallets
// in place: down pulls the peeking next card forward, up sends the current card back and brings
// the previous one forward. The cards follow the finger (see `@/lib/wallet-deck`).
import { router } from 'expo-router';
import { useLayoutEffect, useState } from 'react';
import { scheduleOnRN } from 'react-native-worklets';
import { StyleSheet, View } from 'react-native';
import { FlatList, GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import { useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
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
import { WalletHeroDeck } from '@/components/wallet-hero-card';
import { DIRECTION_OPTIONS } from '@/hooks/use-entry-filter';
import { useHaptics } from '@/hooks/use-haptics';
import { useWalletDetail, type WalletHeaderView } from '@/hooks/use-wallet-detail';
import { dragProgress, SWIPE_DISTANCE, SWIPE_VELOCITY } from '@/lib/wallet-deck';
import { EntryListItem, ListFooter, toListItems } from '@/screens/activity/entry-list';
import { PendingSlot } from '@/screens/home/pending-slot';
import { motion, useContentColumn, useTheme } from '@/theme';

export function WalletDetail({ walletId }: { walletId: string }) {
  const { colors, spacing, size } = useTheme();
  const column = useContentColumn();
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

  // A second tap while the first write runs is ignored, so it must not show the failure toast.
  const onCancel = async (id: string) => {
    if (detail.cancelPending.isRunning()) return;
    haptics.impact('light');
    if ((await detail.cancelPending.run(id)) === undefined) {
      haptics.notify('error');
      setToast({ id: Date.now(), text: "Couldn't cancel. Try again.", kind: 'error' });
    }
  };

  const onPaid = async (id: string) => {
    if (detail.markPaid.isRunning()) return;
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
      <StickyHeader scrolled={scroll.scrolled} style={[styles.nav, column, { paddingTop: 8, paddingBottom: spacing.cardGap }]}>
        <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={back} />
        <View style={styles.spacer} />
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
        contentContainerStyle={[column, { paddingBottom: insets.bottom + spacing.sectionGap }]}
      />
      <DateRangeSheet {...filter.sheet} />
      <Toast toast={toast} onHide={() => setToast(null)} />
    </GestureHandlerRootView>
  );
}

/** Opens another wallet in this screen, without a push, so the swipe reads as a card change. */
/** The finishing move after a swipe or a tap on the peek: standard easing, no overshoot. */
const FINISH = { duration: 320, easing: motion.easing.standard };

function showWallet(id: string) {
  router.setParams({ id });
}

type Swipe = {
  gesture: ReturnType<typeof usePanGesture>;
  progress: SharedValue<number>;
  reduceMotion: boolean;
  /** Finishes a switch to the next wallet from a tap on the peeking card. */
  goNext: () => void;
};

/**
 * The hero deck's vertical swipe. One shared value, `progress`, is the drag over SWIPE_DISTANCE:
 * 0 at rest, 1 (down, next) or -1 (up, previous) at the threshold. Past it, or on a fast flick,
 * the deck finishes with spring.soft and then the route param changes; the screen resets
 * `progress` once the new wallet's data is on screen, so nothing jumps. A short release springs
 * back. Horizontal drags fail the gesture so the back swipe and the list keep working.
 */
function useWalletSwipe(view: WalletHeaderView | null): Swipe {
  const { reduceMotion } = useTheme();
  const haptics = useHaptics();
  const progress = useSharedValue(0);
  // True from a past-threshold release until the new wallet is shown.
  const locked = useSharedValue(false);
  // True once the drag has reached the threshold, so the haptic fires once.
  const crossed = useSharedValue(false);
  const nextId = view?.next?.id ?? null;
  const previousId = view?.previous?.id ?? null;
  const shownId = view?.id ?? null;

  // The new wallet's data has landed: the settled layout equals what the cards already show.
  useLayoutEffect(() => {
    progress.set(0);
    locked.set(false);
    crossed.set(false);
  }, [shownId, progress, locked, crossed]);

  const commit = (direction: 1 | -1, buzz: boolean) => {
    const id = direction === 1 ? nextId : previousId;
    if (!id) return;
    if (buzz) haptics.selection();
    showWallet(id);
  };
  const buzz = () => haptics.selection();

  // Animation-end callbacks do not fire reliably on web, so the switch commits on a JS timer
  // that matches the finishing animation's fixed duration.
  const finishOnRN = (direction: 1 | -1, buzzOnCommit: boolean) => {
    const timing = reduceMotion ? motion.reducedFade : FINISH;
    progress.set(withTiming(direction, timing));
    setTimeout(() => commit(direction, buzzOnCommit), timing.duration);
  };

  const finish = (direction: 1 | -1) => {
    'worklet';
    locked.set(true);
    const buzzOnCommit = !crossed.get();
    crossed.set(true);
    scheduleOnRN(finishOnRN, direction, buzzOnCommit);
  };

  const gesture = usePanGesture({
    enabled: nextId !== null || previousId !== null,
    activeOffsetY: [-12, 12],
    failOffsetX: [-16, 16],
    onUpdate: (event) => {
      'worklet';
      if (locked.get() || reduceMotion) return;
      const p = dragProgress(event.translationY);
      progress.set(p);
      if (Math.abs(p) >= 1 && !crossed.get()) {
        crossed.set(true);
        scheduleOnRN(buzz);
      } else if (Math.abs(p) < 1) crossed.set(false);
    },
    onDeactivate: (event) => {
      'worklet';
      if (locked.get()) return;
      const down = !event.canceled && nextId !== null && (event.translationY > SWIPE_DISTANCE || event.velocityY > SWIPE_VELOCITY);
      const up = !event.canceled && previousId !== null && (event.translationY < -SWIPE_DISTANCE || event.velocityY < -SWIPE_VELOCITY);
      if (down) finish(1);
      else if (up) finish(-1);
      else {
        // A short release, or a cancelled drag (another gesture or the system took the touch).
        crossed.set(false);
        progress.set(reduceMotion ? withTiming(0, motion.reducedFade) : withSpring(0, motion.spring.snappy));
      }
    },
  });

  // A tap on the peeking card runs the same forward animation as a swipe.
  const goNext = () => {
    if (!nextId || locked.get()) return;
    locked.set(true);
    crossed.set(true);
    finishOnRN(1, true);
  };

  return { gesture, progress, reduceMotion, goNext };
}

function Hero({ view, swipe, onArchived }: { view: WalletHeaderView; swipe: Swipe; onArchived: () => void }) {
  const haptics = useHaptics();
  return (
    <GestureDetector gesture={swipe.gesture}>
      {/* No swipe hint for screen readers: TalkBack and VoiceOver keep vertical swipes for
          themselves, so they reach the next wallet through the peeking card's button. */}
      <View>
        <WalletHeroDeck
          current={view}
          previous={view.previous}
          next={view.next}
          progress={swipe.progress}
          reduceMotion={swipe.reduceMotion}
          actionLabel="Add expense"
          onActionPress={(id) => {
            if (!view.canAddExpense) {
              haptics.notify('warning');
              onArchived();
              return;
            }
            haptics.impact('light');
            router.push({ pathname: '/expense/new', params: { walletId: id } });
          }}
          onNextPress={swipe.goNext}
          testID="wallet-hero"
        />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  spacer: { flex: 1 },
  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  summary: { flexShrink: 1 },
});
