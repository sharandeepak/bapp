// To review tab (SPEC.md F3; design keys `review`, `review-assign`, `review-empty`): bank debits
// no pending payment matched. "Assign to wallet" opens a wallet picker and adds a confirmed
// debit; "Ignore" drops the card. Refresh checks bank email (SPEC.md section 5).
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { IconButton, PrimaryPill, SecondaryPill, usePillPairItem } from '@/components/button';
import { displayINR } from '@/components/format';
import { RefreshIcon } from '@/components/icons';
import { Notch } from '@/components/shapes';
import { Sheet } from '@/components/sheet';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Toast, type ToastMessage } from '@/components/toast';
import { WalletPickerGrid } from '@/components/wallet-picker-grid';
import { useHaptics } from '@/hooks/use-haptics';
import { refreshMessage, useRefresh } from '@/hooks/use-refresh';
import { useReview } from '@/hooks/use-review';
import { useWalletList } from '@/hooks/use-wallets';
import { motion, navClearance, useContentColumn, useLayout, useTheme } from '@/theme';
import type { PaymentSignal } from '@/types/payments';

import { MessageIcon } from '../scan/icons';
import { originLabel, payeeLabel, timeLabel } from './labels';

const ICON_CIRCLE = 44;
const HEADER_GAP = 8;
/** "Assign to wallet" in a compact pill: a 119 label and 18 padding each side. */
const ASSIGN_PILL_MIN = 156;

export function Review() {
  const { colors, size, reduceMotion } = useTheme();
  const { gutter } = useLayout();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const { state, assign, ignore, retry } = useReview();
  const refresh = useRefresh();
  const wallets = useWalletList();
  const [assigning, setAssigning] = useState<PaymentSignal | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const toastSeq = useRef(0);
  const show = (text: string, kind: ToastMessage['kind']) => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, text, kind });
  };
  const showError = (error: unknown) => show(error instanceof Error ? error.message : String(error), 'error');

  const onPick = async (walletId: string) => {
    const sms = assigning;
    if (!sms) return;
    void haptics.selection();
    setAssigning(null);
    setBusyId(sms.id);
    try {
      await assign(sms.id, walletId);
      const name = wallets.state.status === 'ready' ? wallets.state.data.find((w) => w.id === walletId)?.name : undefined;
      show(name ? `${displayINR(sms.amount)} assigned to ${name}.` : `${displayINR(sms.amount)} assigned.`, 'success');
    } catch (error) {
      void haptics.notify('error');
      showError(error);
    } finally {
      setBusyId(null);
    }
  };

  const onIgnore = async (sms: PaymentSignal) => {
    void haptics.impact('light');
    setBusyId(sms.id);
    try {
      await ignore(sms.id);
    } catch (error) {
      void haptics.notify('error');
      showError(error);
    } finally {
      setBusyId(null);
    }
  };

  const onRefresh = async () => {
    if (refresh.isRunning()) return;
    void haptics.impact('light');
    const result = await refresh.run();
    if (result === undefined) {
      void haptics.notify('error');
      show("Couldn't check bank email. Try again.", 'error');
    } else if (result.paused) {
      void haptics.notify('warning');
      show(result.paused, 'warning');
    } else {
      const text = refreshMessage(result);
      if (text) show(text, 'success');
    }
  };

  const fade = reduceMotion ? motion.duration.reducedFade : motion.duration.standard;
  // Cards below an assigned or ignored one slide up into its place. Reduce Motion lets them jump.
  const closeGap = reduceMotion ? undefined : LinearTransition.duration(motion.duration.standard).easing(motion.easing.standard);

  return (
    <View testID="review-screen" style={[styles.fill, { backgroundColor: colors.canvas }]}>
      {/* The header follows the content column, so Refresh lines up with the cards on a wide window.
          Both sides reserve the button's width plus a gap, so a large title stays centred and wraps
          before it reaches Refresh. */}
      <View style={[column, styles.header, { marginTop: insets.top + 12, paddingHorizontal: gutter + size.iconButton + HEADER_GAP }]}>
        <AppText variant="screenTitle" accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Review
        </AppText>
        <View style={[styles.headerAction, { right: gutter }]}>
          <IconButton icon={RefreshIcon} accessibilityLabel="Refresh" onPress={() => void onRefresh()} disabled={refresh.state.status === 'running'} spinning={refresh.state.status === 'running'} testID="review-refresh" />
        </View>
      </View>

      {state.status === 'loading' ? <LoadingState rows={2} testID="review-loading" /> : null}
      {state.status === 'error' ? (
        <View style={[column, { paddingVertical: gutter }]}>
          <ErrorState title="Couldn't load To review" line={state.error.message} onRetry={retry} testID="review-error" />
        </View>
      ) : null}
      {state.status === 'ready' && state.data.length === 0 ? (
        <Animated.View entering={FadeIn.duration(fade)} style={[styles.empty, column, { paddingBottom: navClearance }]}>
          <EmptyState bare title="Nothing to review" line="Bank debits we can't match to a payment will show up here." testID="review-empty" />
        </Animated.View>
      ) : null}
      {state.status === 'ready' && state.data.length > 0 ? (
        <Animated.FlatList
          data={state.data}
          itemLayoutAnimation={closeGap}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.list, column, { paddingBottom: navClearance + insets.bottom }]}
          ListHeaderComponent={
            <AppText variant="body" style={[styles.intro, { color: colors.textMuted }]}>
              Bank debits we couldn&apos;t match to a payment.
            </AppText>
          }
          renderItem={({ item, index }) => (
            <ReviewCard
              sms={item}
              notch={index > 0}
              enterDelay={index < motion.list.maxStaggered ? index * motion.list.stagger : 0}
              busy={busyId === item.id}
              onAssign={() => setAssigning(item)}
              onIgnore={() => void onIgnore(item)}
            />
          )}
        />
      ) : null}

      <Sheet
        isPresented={assigning !== null}
        onDismiss={() => setAssigning(null)}
        title={assigning ? `Assign ${displayINR(assigning.amount)} to` : undefined}
        subtitle={assigning ? `${payeeLabel(assigning)} · ${timeLabel(assigning.receivedAt)}` : undefined}
        testID="review-assign-sheet"
      >
        {wallets.state.status === 'ready' ? (
          <WalletPickerGrid
            wallets={wallets.state.data.map((w) => ({
              id: w.id,
              emoji: w.icon,
              name: w.name,
              amount: w.hasLimit ? w.available : w.spentThisPeriod,
              noLimit: !w.hasLimit,
              isOverspent: w.isOverspent,
            }))}
            onSelect={(id) => void onPick(id)}
          />
        ) : wallets.state.status === 'error' ? (
          <ErrorState bare title="Couldn't load wallets" line={wallets.state.error.message} onRetry={wallets.retry} />
        ) : (
          <LoadingState bare rows={2} />
        )}
      </Sheet>
      <Toast toast={toast} onHide={() => setToast(null)} testID="review-toast" />
    </View>
  );
}

type CardProps = { sms: PaymentSignal; notch: boolean; enterDelay: number; busy: boolean; onAssign: () => void; onIgnore: () => void };

function ReviewCard({ sms, notch, enterDelay, busy, onAssign, onIgnore }: CardProps) {
  const { colors, radii, spacing, reduceMotion } = useTheme();
  // Rows fade and rise 8 pt, staggered 30 ms (SPEC.md section 9). Reduce Motion fades only.
  const opacity = useSharedValue(0);
  const rise = useSharedValue(reduceMotion ? 0 : motion.list.rise);
  const enter = useEffectEvent(() => {
    const timing = reduceMotion ? motion.reducedFade : { duration: motion.duration.standard, easing: motion.easing.standard };
    opacity.set(withDelay(reduceMotion ? 0 : enterDelay, withTiming(1, timing)));
    rise.set(withDelay(reduceMotion ? 0 : enterDelay, withTiming(0, timing)));
  });
  // Runs once, on mount.
  useEffect(() => enter(), []);
  const enterStyle = useAnimatedStyle(() => ({ opacity: opacity.get(), transform: [{ translateY: rise.get() }] }));
  const payee = payeeLabel(sms);
  const origin = originLabel(sms);
  const meta = origin ? `${origin} · ${timeLabel(sms.receivedAt)}` : timeLabel(sms.receivedAt);
  const amount = displayINR(sms.amount);
  const pairItem = usePillPairItem(ASSIGN_PILL_MIN);

  return (
    <Animated.View
      exiting={FadeOut.duration(reduceMotion ? motion.duration.reducedFade : motion.duration.standard)}
      testID={`review-card-${sms.id}`}
      style={[styles.card, { backgroundColor: colors.card, borderRadius: radii.card, padding: spacing.cardPadding }, enterStyle]}
    >
      {notch ? <Notch /> : null}
      <View style={styles.row} accessible accessibilityLabel={`${amount} to ${payee}, ${meta}`}>
        <View style={[styles.icon, { backgroundColor: colors.cardAlt }]}>
          <MessageIcon color={colors.text} size={22} />
        </View>
        <View style={styles.text}>
          <AppText variant="body" style={{ color: colors.text }} numberOfLines={1}>
            {payee}
          </AppText>
          <AppText variant="label" style={{ color: colors.textMuted }}>
            {meta}
          </AppText>
        </View>
        <AppText variant="amount" style={{ color: colors.text }}>
          {amount}
        </AppText>
      </View>
      <View style={styles.actions}>
        <PrimaryPill label="Assign to wallet" compact onPress={onAssign} disabled={busy} style={pairItem} testID={`review-assign-${sms.id}`} />
        <SecondaryPill label="Ignore" onPress={onIgnore} surface="card" disabled={busy} style={pairItem} testID={`review-ignore-${sms.id}`} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  headerAction: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' },
  title: { textAlign: 'center' },
  empty: { flex: 1, justifyContent: 'center' },
  list: { gap: 12, paddingTop: 12 },
  intro: { paddingHorizontal: 4 },
  card: { position: 'relative', gap: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: ICON_CIRCLE, height: ICON_CIRCLE, borderRadius: ICON_CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  // Assign and Ignore share the row in equal halves, or stack when a half is too narrow for the label.
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
});
