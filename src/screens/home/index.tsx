// Home (SPEC.md section 8, design `home` and `home-pending`): greeting, summary card with the
// segmented ring and "Scan & pay", the pending banner, wallet tiles in the saved style with a
// "New wallet" tile, and the Recent card with "View all". Refresh checks bank email (SPEC.md section 5).
// Until you pick tracked accounts, a note asks once (SPEC.md section 5, tracked accounts).
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { IconButton, SecondaryPill, TextLink } from '@/components/button';
import { EntryRow } from '@/components/entry-row';
import { GearIcon, PlusIcon, RefreshIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { SummaryCard } from '@/components/summary-card';
import { Toast, type ToastMessage } from '@/components/toast';
import { WalletTile } from '@/components/wallet-tile';
import type { WalletTileView } from '@/hooks/entry-view';
import { useHaptics } from '@/hooks/use-haptics';
import { type HomeView, type RecentState, useHome } from '@/hooks/use-home';
import { useRefresh } from '@/hooks/use-refresh';
import { usePickPrompt } from '@/hooks/use-tracked-accounts';
import { RiseIn } from '@/screens/activity/entry-list';
import { motion, navClearance, useContentColumn, useLayout, useTheme } from '@/theme';
import type { TileStyle } from '@/types/settings';

import { useCrossfadeIn, WarningNote } from '../onboarding/parts';
import { PendingSlot } from './pending-slot';

export function Home() {
  const { colors, spacing } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const { state, recent, retry, retryRecent, cancelPending, markPaid } = useHome();
  const refresh = useRefresh();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const scroll = useScrolled();

  // A second tap while the first write runs is ignored, so it must not show the failure toast.
  const onCancel = async (id: string) => {
    if (cancelPending.isRunning()) return;
    haptics.impact('light');
    const done = await cancelPending.run(id);
    if (done === undefined) {
      haptics.notify('error');
      setToast({ id: Date.now(), text: "Couldn't cancel. Try again.", kind: 'error' });
    }
  };

  const onPaid = async (id: string) => {
    if (markPaid.isRunning()) return;
    if ((await markPaid.run(id)) === undefined) {
      haptics.notify('error');
      setToast({ id: Date.now(), text: "Couldn't mark it as paid. Try again.", kind: 'error' });
      return;
    }
    haptics.notify('success');
  };

  const onRefresh = async () => {
    if (refresh.isRunning()) return;
    haptics.impact('light');
    const result = await refresh.run();
    if (result === undefined) {
      haptics.notify('error');
      setToast({ id: Date.now(), text: "Couldn't check bank email. Try again.", kind: 'error' });
    } else if (result.paused) {
      haptics.notify('warning');
      setToast({ id: Date.now(), text: result.paused, kind: 'warning' });
    }
  };

  const busy = markPaid.state.status === 'running' || cancelPending.state.status === 'running';

  return (
    <View testID="home-screen" style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <StickyHeader scrolled={scroll.scrolled} style={[column, { paddingTop: 16, paddingBottom: spacing.cardGap }]}>
        {state.status === 'ready' ? <Greeting view={state.view} refreshing={refresh.state.status === 'running'} onRefresh={() => void onRefresh()} /> : null}
      </StickyHeader>
      <ScrollView {...scroll.scrollProps} contentContainerStyle={[column, { paddingTop: spacing.sectionGap - spacing.cardGap, paddingBottom: insets.bottom + navClearance, gap: spacing.sectionGap }]}>
        {state.status === 'loading' ? <LoadingState rows={4} /> : null}
        {state.status === 'error' ? <ErrorState title="Couldn't load your wallets" line="Your data is still on this phone." onRetry={retry} /> : null}
        {state.status === 'ready' ? <Ready view={state.view} recent={recent} onRetryRecent={retryRecent} onCancel={onCancel} onPaid={onPaid} busy={busy} /> : null}
      </ScrollView>
      <Toast toast={toast} onHide={() => setToast(null)} />
    </View>
  );
}

/** Greeting, what's left, Refresh and the Settings gear. Stays above the scrolling content. */
function Greeting({ view, refreshing, onRefresh }: { view: HomeView; refreshing: boolean; onRefresh: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.header}>
      <View style={styles.grow}>
        <AppText variant="greeting" accessibilityRole="header" style={{ color: colors.text }}>
          {view.greeting}
        </AppText>
        <AppText variant="body" style={[styles.subtitle, { color: colors.textMuted }]} testID="home-left">
          {view.subtitle}
        </AppText>
      </View>
      <IconButton icon={RefreshIcon} accessibilityLabel="Refresh" onPress={onRefresh} disabled={refreshing} testID="home-refresh" />
      <IconButton icon={GearIcon} accessibilityLabel="Settings" onPress={() => router.navigate('/settings')} />
    </View>
  );
}

type ReadyProps = { view: HomeView; recent: RecentState; onRetryRecent: () => void; onCancel: (id: string) => void; onPaid: (id: string) => void; busy: boolean };

function Ready({ view, recent, onRetryRecent, onCancel, onPaid, busy }: ReadyProps) {
  const { colors, spacing, reduceMotion } = useTheme();
  const haptics = useHaptics();
  const askPick = usePickPrompt();
  const fadeIn = useCrossfadeIn();
  const fadeOut = FadeOut.duration(reduceMotion ? motion.duration.reducedFade : motion.duration.standard);

  return (
    <>
      {/* The prompt's query can land after the summary card, so it fades in rather than popping. */}
      {askPick ? (
        <Animated.View entering={fadeIn} exiting={fadeOut}>
          <WarningNote icon="info" text="Pick the accounts to track. Until you do, debits from every account in your SMS and email count." testID="pick-accounts-prompt">
            <SecondaryPill label="Pick accounts" onPress={() => router.push('/settings/tracked-accounts')} testID="pick-accounts-open" />
          </WarningNote>
        </Animated.View>
      ) : null}
      <View>
        <SummaryCard
          monthLabel={view.monthLabel}
          totalLeft={view.totalLeft}
          totalMonthly={view.totalMonthly}
          segments={view.segments}
          resetLabel={view.resetLabel}
          actionLabel="Scan & pay"
          onActionPress={() => {
            haptics.impact('light');
            router.push('/scan');
          }}
          testID="summary-card"
        />
        <PendingSlot pending={view.pending} onCancel={onCancel} onPaid={onPaid} busy={busy} topGap={spacing.cardGap} />
      </View>

      <View style={{ gap: spacing.cardGap }}>
        <AppText variant="cardTitle" accessibilityRole="header" style={{ color: colors.text }}>
          Wallets
        </AppText>
        <TileGrid tiles={view.tiles} tileStyle={view.tileStyle} />
      </View>

      <RecentCard recent={recent} onRetry={onRetryRecent} />
    </>
  );
}

function TileGrid({ tiles, tileStyle }: { tiles: WalletTileView[]; tileStyle: TileStyle }) {
  const { spacing } = useTheme();
  const { walletColumns } = useLayout();
  const haptics = useHaptics();
  const cells: (WalletTileView | 'new')[] = [...tiles, 'new'];
  const rows: (WalletTileView | 'new')[][] = [];
  for (let i = 0; i < cells.length; i += walletColumns) rows.push(cells.slice(i, i + walletColumns));

  return (
    <View style={{ gap: spacing.cardGap }}>
      {rows.map((row, r) => (
        <View key={r} style={[styles.tileRow, { gap: spacing.cardGap }]}>
          {row.map((cell, c) => (
            <RiseIn key={cell === 'new' ? 'new' : cell.id} index={r * walletColumns + c} rise style={styles.grow}>
              {cell === 'new' ? (
                <NewWalletTile />
              ) : (
                <WalletTile
                  emoji={cell.emoji}
                  name={cell.name}
                  accent={cell.colorKey}
                  countLabel={cell.countLabel}
                  amount={cell.amount}
                  progress={cell.progress}
                  status={cell.status}
                  tileStyle={tileStyle}
                  notch={r > 0}
                  onPress={() => {
                    haptics.impact('light');
                    router.push({ pathname: '/wallet/[id]', params: { id: cell.id } });
                  }}
                  testID={`wallet-tile-${cell.name}`}
                />
              )}
            </RiseIn>
          ))}
          {Array.from({ length: walletColumns - row.length }, (_, i) => (
            <View key={`spacer-${i}`} style={styles.grow} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** The dashed "New wallet" tile at the end of the grid (design `home`). */
function NewWalletTile() {
  const { colors, radii, size } = useTheme();
  const haptics = useHaptics();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel="New wallet"
      onPress={() => {
        haptics.impact('light');
        router.push('/wallet/new');
      }}
      containerStyle={styles.grow}
      style={[styles.newTile, { borderRadius: radii.tile, borderColor: colors.dash }]}
    >
      <View style={[styles.newCircle, { width: size.iconButton, height: size.iconButton, backgroundColor: colors.card }]}>
        <PlusIcon color={colors.text} size={size.icon} />
      </View>
      <AppText variant="label" style={{ color: colors.textMuted }}>
        New wallet
      </AppText>
    </PressScale>
  );
}

function RecentCard({ recent, onRetry }: { recent: RecentState; onRetry: () => void }) {
  const { colors, radii } = useTheme();
  const haptics = useHaptics();

  return (
    <View style={[styles.recent, { backgroundColor: colors.card, borderRadius: radii.card }]} testID="recent-card">
      <View style={styles.recentHeader}>
        <AppText variant="cardTitle" accessibilityRole="header" style={{ color: colors.text }}>
          Recent
        </AppText>
        <TextLink
          label="View all"
          onPress={() => {
            haptics.selection();
            router.navigate('/activity');
          }}
        />
      </View>
      {recent.status === 'loading' ? <LoadingState rows={4} bare /> : null}
      {recent.status === 'error' ? <ErrorState bare title="Couldn't load entries" line="Your data is still on this phone." onRetry={onRetry} /> : null}
      {recent.status === 'ready' && recent.rows.length === 0 ? <EmptyState bare title="No spends yet" line="Scan a shop's QR or add an expense in a wallet." /> : null}
      {recent.status === 'ready'
        ? recent.rows.map((row, i) => (
            <RiseIn key={row.id} index={i} rise>
              <EntryRow
                leading={row.leading}
                title={row.title}
                meta={row.meta}
                amount={row.amount}
                direction={row.direction}
                tag={row.tag}
                onPress={() => {
                  haptics.impact('light');
                  router.push({ pathname: '/entry/[id]', params: { id: row.id } });
                }}
                testID={`recent-row-${row.id}`}
              />
            </RiseIn>
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  subtitle: { marginTop: 2 },
  tileRow: { flexDirection: 'row' },
  newTile: { flex: 1, minHeight: 148, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 10 },
  newCircle: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  recent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 10 },
  recentHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
