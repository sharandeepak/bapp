// Home (SPEC.md section 8, design `home` and `home-pending`): greeting, summary card with the
// segmented ring and "Scan & pay", the pending banner, wallet tiles in the saved style under a
// "Wallets" heading with "All wallets", and the Recent card with "View all". Refresh checks bank email (SPEC.md section 5).
// Until you pick tracked accounts, a note asks once (SPEC.md section 5, tracked accounts).
// Another says when subscription reminders may not fire (SPEC.md section 15).
import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { IconButton, SecondaryPill, TextLink } from '@/components/button';
import { useCrossfadeIn, WarningNote } from '@/components/card-parts';
import { EntryRow } from '@/components/entry-row';
import { GearIcon, RefreshIcon } from '@/components/icons';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { SummaryCard } from '@/components/summary-card';
import { Toast, type ToastMessage } from '@/components/toast';
import { WalletTile } from '@/components/wallet-tile';
import type { WalletTileView } from '@/hooks/entry-view';
import { useHaptics } from '@/hooks/use-haptics';
import { type HomeView, type RecentState, useHome } from '@/hooks/use-home';
import { refreshMessage, useRefresh } from '@/hooks/use-refresh';
import { useReminderWarning } from '@/hooks/use-subscriptions';
import { usePickPrompt } from '@/hooks/use-tracked-accounts';
import { RiseIn } from '@/screens/activity/entry-list';
import { motion, navClearance, useContentColumn, useLayout, useTheme } from '@/theme';
import type { TileStyle } from '@/types/settings';

import { PendingSlot } from './pending-slot';
import { SetupCard, SetupSheet, useSetupSheet } from './setup-card';

export function Home() {
  const { colors, spacing } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const { state, recent, retry, retryRecent, cancelPending, markPaid } = useHome();
  const refresh = useRefresh();
  const setup = useSetupSheet();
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
    } else {
      const text = refreshMessage(result);
      if (text) setToast({ id: Date.now(), text, kind: 'success' });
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
        {state.status === 'ready' ? <Ready view={state.view} recent={recent} onRetryRecent={retryRecent} onCancel={onCancel} onPaid={onPaid} busy={busy} setupCard={<SetupCard {...setup} />} /> : null}
      </ScrollView>
      <SetupSheet {...setup} />
      <Toast toast={toast} onHide={() => setToast(null)} />
    </View>
  );
}

/** Greeting, Refresh and the Settings gear. Stays above the scrolling content. */
function Greeting({ view, refreshing, onRefresh }: { view: HomeView; refreshing: boolean; onRefresh: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.header}>
      <View style={styles.grow}>
        <AppText variant="greeting" accessibilityRole="header" style={{ color: colors.text }}>
          {view.greeting}
        </AppText>
      </View>
      <IconButton icon={RefreshIcon} accessibilityLabel="Refresh" onPress={onRefresh} disabled={refreshing} spinning={refreshing} testID="home-refresh" />
      <IconButton icon={GearIcon} accessibilityLabel="Settings" onPress={() => router.navigate('/settings')} testID="home-settings" />
    </View>
  );
}

type ReadyProps = { view: HomeView; recent: RecentState; onRetryRecent: () => void; onCancel: (id: string) => void; onPaid: (id: string) => void; busy: boolean; setupCard: ReactNode };

function Ready({ view, recent, onRetryRecent, onCancel, onPaid, busy, setupCard }: ReadyProps) {
  const { colors, spacing, reduceMotion } = useTheme();
  const haptics = useHaptics();
  const askPick = usePickPrompt();
  const { warning, fix, fixState } = useReminderWarning();
  const fadeIn = useCrossfadeIn();
  const fadeOut = FadeOut.duration(reduceMotion ? motion.duration.reducedFade : motion.duration.standard);

  return (
    <>
      {warning ? (
        <Animated.View entering={fadeIn} exiting={fadeOut}>
          <WarningNote text={fixState.status === 'error' ? `Couldn't open that page. ${fixState.error.message}` : `Reminders may not fire. ${warning === 'notifications' ? 'Notifications are off for bapp.' : 'Alarms & reminders is off for bapp.'}`} testID="reminder-warning">
            <SecondaryPill
              label="Fix"
              accessibilityLabel="Fix reminders"
              onPress={() => {
                haptics.impact('light');
                void fix();
              }}
              testID="reminder-warning-fix"
            />
          </WarningNote>
        </Animated.View>
      ) : null}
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

      {setupCard}

      <View style={{ gap: spacing.cardGap }}>
        <View style={styles.sectionHeader}>
          <AppText variant="cardTitle" accessibilityRole="header" style={{ color: colors.text }}>
            Wallets
          </AppText>
          <TextLink
            label="All wallets"
            onPress={() => {
              haptics.selection();
              router.push('/settings/wallets');
            }}
            testID="home-all-wallets"
          />
        </View>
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
  const rows: WalletTileView[][] = [];
  for (let i = 0; i < tiles.length; i += walletColumns) rows.push(tiles.slice(i, i + walletColumns));

  return (
    <View style={{ gap: spacing.cardGap }}>
      {rows.map((row, r) => (
        <View key={r} style={[styles.tileRow, { gap: spacing.cardGap }]}>
          {row.map((cell, c) => (
            <RiseIn key={cell.id} index={r * walletColumns + c} rise style={styles.grow}>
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
  tileRow: { flexDirection: 'row' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 10 },
  recentHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
