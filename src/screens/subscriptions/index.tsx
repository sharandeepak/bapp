// Subscriptions tab (SPEC.md section 15, design `subs`, `subs-cal`, `subs-bar`, `subs-empty`):
// the Up next card, then the plans as a runway, a month dial or monthly columns.
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { IconButton, PrimaryPill } from '@/components/button';
import { AlertIcon, ChartIcon, ClockIcon, PlusIcon, RunwayIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { ErrorState, LoadingState } from '@/components/states';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { Toast, type ToastMessage } from '@/components/toast';
import { subscriptionsView, type SubscriptionCard } from '@/hooks/subscription-view';
import { useHaptics } from '@/hooks/use-haptics';
import { type SubscriptionsOverview, useReminderWarning, useSubscriptionActions, useSubscriptions } from '@/hooks/use-subscriptions';
import { fontScaleCap, navClearance, radii, tint, tintAlpha, type, useContentColumn, useLayout, useTheme } from '@/theme';

import { useCrossfadeIn } from '@/components/card-parts';
import { EmptyRunway } from './empty-runway';
import { MonthDial } from './month-dial';
import { Runway, StoppedPlans } from './runway';
import { SpendMonths } from './spend-months';
import { UpNextCard, UpNextRow } from './up-next';

const LENSES = [
  { value: 'runway', label: 'Runway', Icon: RunwayIcon },
  { value: 'month', label: 'Month', Icon: ClockIcon },
  { value: 'spend', label: 'Spend', Icon: ChartIcon },
] as const;
type Lens = (typeof LENSES)[number]['value'];

export function Subscriptions() {
  const { colors, spacing } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const scroll = useScrolled();
  const haptics = useHaptics();
  const { state, retry } = useSubscriptions();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const view = state.status === 'ready' ? subscriptionsView(state.data) : null;

  const add = () => {
    haptics.impact('light');
    router.navigate('/subscription/new');
  };

  return (
    <View testID="subscriptions-screen" style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <StickyHeader scrolled={scroll.scrolled} style={[column, styles.header, { paddingBottom: spacing.cardGap }]}>
        <View style={styles.heading}>
          <AppText variant="pageTitle" accessibilityRole="header" style={{ color: colors.text }}>
            Subscriptions
          </AppText>
          {view ? (
            <AppText variant="subsDetail" style={{ color: colors.textMuted }} testID="subscriptions-headline">
              {view.headline}
            </AppText>
          ) : null}
        </View>
        <IconButton icon={PlusIcon} accessibilityLabel="Add subscription" onPress={add} testID="subscription-add" />
      </StickyHeader>
      <ScrollView {...scroll.scrollProps} contentContainerStyle={[column, { paddingTop: 4, paddingBottom: insets.bottom + navClearance + spacing.sectionGap, gap: 16 }]}>
        {state.status === 'loading' ? <LoadingState rows={5} /> : null}
        {state.status === 'error' ? <ErrorState title="Couldn't load your subscriptions" line="Your data is still on this phone." onRetry={retry} /> : null}
        {view?.empty ? <EmptyRunway onAdd={add} /> : null}
        {state.status === 'ready' && view && !view.empty ? <Plans data={state.data} onToast={setToast} /> : null}
      </ScrollView>
      <Toast toast={toast} onHide={() => setToast(null)} testID="subscriptions-toast" />
    </View>
  );
}

function Plans({ data, onToast }: { data: SubscriptionsOverview; onToast: (toast: ToastMessage) => void }) {
  const haptics = useHaptics();
  const actions = useSubscriptionActions();
  const [lens, setLens] = useState<Lens>('runway');
  const fadeIn = useCrossfadeIn();
  const view = subscriptionsView(data);

  const open = (id: string) => {
    haptics.impact('light');
    router.navigate({ pathname: '/subscription/[id]', params: { id } });
  };
  const failed = () => {
    haptics.notify('error');
    onToast({ id: Date.now(), kind: 'error', text: "Couldn't save your answer. Try again." });
  };
  const keep = async (card: SubscriptionCard) => {
    if (actions.isRunning()) return;
    if (!(await actions.keep(card.id))) return failed();
    haptics.notify('success');
    onToast({ id: Date.now(), kind: 'success', text: 'Kept. bapp asks again before the next charge.' });
  };
  const cancel = async (card: SubscriptionCard) => {
    // UPI AutoPay has two steps to tick, on the subscription's own screen.
    if (card.twoSteps) {
      haptics.impact('light');
      return router.navigate({ pathname: '/subscription/[id]', params: { id: card.id, cancel: '1' } });
    }
    if (actions.isRunning()) return;
    if (!(await actions.cancel(card.id))) return failed();
    haptics.impact('heavy');
    onToast({ id: Date.now(), kind: 'success', text: `${card.name} cancelled. Reminders stopped.` });
  };

  return (
    <>
      {view.warning ? <WarningStrip text={view.warning} /> : null}
      {view.upNext && lens === 'runway' ? (
        <UpNextCard card={view.upNext} missed={view.missed} busy={actions.state.status === 'running'} onOpen={open} onKeep={keep} onCancel={cancel} />
      ) : null}
      {view.upNext && lens !== 'runway' ? <UpNextRow card={view.upNext} onOpen={open} /> : null}
      <LensSwitch
        value={lens}
        onChange={(next) => {
          if (next === lens) return;
          haptics.selection();
          setLens(next);
        }}
      />
      <Animated.View key={lens} entering={fadeIn} style={styles.lens}>
        {lens === 'runway' ? <Runway rows={view.runway} alone={view.upNext !== null} onOpen={open} /> : null}
        {lens === 'runway' ? <StoppedPlans plans={view.stopped} onOpen={open} /> : null}
        {lens === 'month' ? <MonthDial data={data} onOpen={open} /> : null}
        {lens === 'spend' ? <SpendMonths data={data} onOpen={open} /> : null}
      </Animated.View>
    </>
  );
}

/** Reminders may not come: one line and Fix, which opens the Android page or prompt. */
function WarningStrip({ text }: { text: string }) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const { fix, fixState } = useReminderWarning();
  return (
    <View testID="subscriptions-warning" style={[styles.strip, { borderRadius: radii.tile, backgroundColor: tint(colors.warning, tintAlpha.warningTag) }]}>
      <AlertIcon color={colors.warningInk} size={20} />
      <AppText variant="subsDetail" style={[styles.grow, { color: colors.text }]}>
        {fixState.status === 'error' ? `Couldn't open that page. ${fixState.error.message}` : text}
      </AppText>
      <PrimaryPill
        compact
        label="Fix"
        accessibilityLabel="Fix reminders"
        onPress={() => {
          haptics.impact('light');
          void fix();
        }}
      />
    </View>
  );
}

/** The tabs are 40 high in a 4 pt frame, so a fingertip gets 48. */
const LENS_SLOP = { top: 4, bottom: 4 };
/** The width of the three tabs with their icons: what is fixed, and the labels at font scale 1. */
const LENS_FIXED = 168;
const LENS_LABELS = 136;

/** Three tabs with icons that hug their labels. SegmentedControl is full width and has no icons. */
function LensSwitch({ value, onChange }: { value: Lens; onChange: (value: Lens) => void }) {
  const { colors } = useTheme();
  const { windowWidth, columnInset } = useLayout();
  const { fontScale } = useWindowDimensions();
  // A narrow window or a large font has room for the labels only.
  const icons = windowWidth - 2 * columnInset >= LENS_FIXED + LENS_LABELS * fontScaleCap(type.subsDetailStrong.maxScale, fontScale);
  return (
    <View accessibilityRole="tablist" accessibilityLabel="View" style={[styles.lenses, { backgroundColor: colors.card }]}>
      {LENSES.map(({ value: lens, label, Icon }) => {
        const selected = lens === value;
        const ink = selected ? colors.onInk : colors.text;
        return (
          <PressScale
            key={lens}
            accessibilityRole="tab"
            accessibilityLabel={label}
            aria-selected={selected}
            onPress={() => onChange(lens)}
            testID={`lens-${lens}`}
            hitSlop={LENS_SLOP}
            style={[styles.lensTab, icons && styles.lensTabIcon, { backgroundColor: selected ? colors.ink : 'transparent' }]}
          >
            {icons ? <Icon color={ink} size={18} /> : null}
            <AppText variant="subsDetailStrong" style={{ color: ink }} numberOfLines={1}>
              {label}
            </AppText>
          </PressScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  heading: { flex: 1, paddingLeft: 4, paddingTop: 2 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingTop: 12 },
  lens: { gap: 16 },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingLeft: 14, paddingRight: 8 },
  lenses: { alignSelf: 'flex-start', flexDirection: 'row', gap: 2, padding: 4, borderRadius: radii.pill },
  lensTab: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, borderRadius: radii.pill },
  lensTabIcon: { paddingRight: 16 },
});
