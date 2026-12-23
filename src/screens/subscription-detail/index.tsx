// One subscription (SPEC.md section 15, design `subs-detail`): days left, the reminders before the
// charge, how it is paid, its charges, and the two answers. A stopped one shows what is still open.
import { router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { BottomFade } from '@/components/bottom-fade';
import { IconButton, PrimaryPill, TextLink } from '@/components/button';
import { AlertIcon, BackIcon, CalendarIcon, type IconProps, PencilIcon, WalletIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { Sheet } from '@/components/sheet';
import { ErrorState, LoadingState } from '@/components/states';
import { StatusTag } from '@/components/status-tag';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { Toast, type ToastMessage } from '@/components/toast';
import { Toggle } from '@/components/toggle';
import { detailView, type SubscriptionDetailView } from '@/hooks/subscription-view';
import { useHaptics } from '@/hooks/use-haptics';
import { type SubscriptionDetail as Detail, useOpenUpiApp, useSubscription, useSubscriptionActions } from '@/hooks/use-subscriptions';
import { motion, radii, tint, tintAlpha, useContentColumn, useTheme } from '@/theme';

import { useCrossfadeIn } from '@/components/card-parts';
import { BellIcon, PhoneIcon } from '../settings/icons';
import { useLeaveOnce } from '../subscription-form/sheet-screen';
import { useNameLines } from '../subscriptions/countdown';
import { AnswerPill } from '../subscriptions/up-next';
import { CancelSheet } from './cancel-sheet';
import { Hero } from './hero';

/** The dock's height until it is measured. Its two answers stack when the text is large. */
const DOCK = 118;
/** Space between the last row and the dock. */
const DOCK_LEAD = 14;
/** The dock's fade is solid from here down, so the pills stand on plain canvas. */
const DOCK_SOLID = 0.36;
/** The least space under the dock's pills, and how far they stay from Android's navigation bar. */
const DOCK_BOTTOM = 34;
const DOCK_INSET = 12;
/** Under the last row when there is no dock. */
const END = 40;
/** A weekly plan makes 52 charges a year, so older ones wait behind a link. */
const RECENT_CHARGES = 12;

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/subscriptions'));

export function SubscriptionDetail({ subscriptionId }: { subscriptionId: string }) {
  const { colors } = useTheme();
  const column = useContentColumn();
  const scroll = useScrolled();
  const { state, retry } = useSubscription(subscriptionId);
  // Deleting it makes the next read fail, so the screen goes blank while it closes.
  const [leaving, setLeaving] = useState(false);
  const leave = useLeaveOnce();

  return (
    <View testID="subscription-screen" style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <StickyHeader scrolled={scroll.scrolled} style={[column, styles.header]}>
        <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={() => leave(goBack)} testID="back-button" />
        {state.status === 'ready' ? (
          <IconButton icon={PencilIcon} iconSize={20} accessibilityLabel="Edit subscription" onPress={() => router.navigate({ pathname: '/subscription/[id]/edit', params: { id: subscriptionId } })} testID="subscription-edit" />
        ) : null}
      </StickyHeader>
      {state.status === 'ready' ? (
        <Ready detail={state.data} scrollProps={scroll.scrollProps} onLeaving={setLeaving} onRemoved={() => leave(goBack)} />
      ) : leaving ? null : (
        <View style={column}>
          {state.status === 'loading' ? <LoadingState rows={5} /> : <ErrorState title="Couldn't load this subscription" line={state.error.message} onRetry={retry} />}
        </View>
      )}
    </View>
  );
}

type ReadyProps = { detail: Detail; scrollProps: ReturnType<typeof useScrolled>['scrollProps']; onLeaving: (leaving: boolean) => void; onRemoved: () => void };

function Ready({ detail, scrollProps, onLeaving, onRemoved }: ReadyProps) {
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const actions = useSubscriptionActions();
  const openUpiApp = useOpenUpiApp();
  const { cancel } = useLocalSearchParams<{ cancel?: string }>();
  const view = detailView(detail);
  const { id, name, kept, twoSteps } = view.card;
  const [sheet, setSheet] = useState<'cancel' | 'delete' | null>(cancel && twoSteps && !view.cancelled ? 'cancel' : null);
  // Counted, so the same words twice show two toasts.
  const [toast, setToast] = useState<{ count: number; shown: ToastMessage | null }>({ count: 0, shown: null });
  /** The last failure, for an open sheet. */
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [dock, setDock] = useState(DOCK);
  const answering = !view.cancelled && !kept;
  const checks = detail.subscription.cancelChecks ?? { merchant: false, autopay: false };

  const say = (kind: ToastMessage['kind'], text: string) => setToast(({ count }) => ({ count: count + 1, shown: { id: count + 1, kind, text } }));
  const openSheet = (next: 'cancel' | 'delete') => {
    setSheetError(null);
    setSheet(next);
  };
  /** In both places: the sheet covers the toast, and may be closed before the step fails. */
  const fail = (text: string) => {
    setSheetError(text);
    say('error', text);
  };
  /** Runs one answer. A failure shows in the toast and in an open sheet, and nothing is changed. */
  const run = async (step: Promise<true | undefined>, done: () => void) => {
    setSheetError(null);
    if (await step) return done();
    haptics.notify('error');
    fail("Couldn't save that. Try again.");
  };
  const keep = () =>
    run(actions.keep(id), () => {
      haptics.notify('success');
      say('success', 'Kept. bapp asks again before the next charge.');
    });
  const stop = (ticked?: typeof checks) =>
    run(actions.cancel(id, ticked), () => {
      setSheet(null);
      haptics.impact('heavy');
      const open = twoSteps && !ticked?.autopay;
      say(open ? 'warning' : 'success', open ? `${name} cancelled. AutoPay may still be active.` : `${name} cancelled. Reminders stopped.`);
    });
  const tick = (next: Partial<typeof checks>, text: string) =>
    run(actions.setChecks(id, { ...checks, ...next }), () => {
      haptics.notify('success');
      say('success', text);
    });
  const remove = async () => {
    setSheetError(null);
    onLeaving(true);
    if (await actions.remove(id)) {
      haptics.impact('heavy');
      return onRemoved();
    }
    onLeaving(false);
    haptics.notify('error');
    fail("Couldn't delete it. Try again.");
  };
  const cancelIt = () => {
    if (!twoSteps) return stop();
    haptics.impact('light');
    openSheet('cancel');
  };
  const openApp = async () => {
    haptics.impact('light');
    const app = detail.subscription.upiApp;
    if (app && !(await openUpiApp(app))) fail(`Couldn't open ${view.upiAppName}. Open it yourself.`);
  };
  const guard = (step: () => unknown) => () => {
    if (!actions.isRunning()) step();
  };
  const busy = actions.state.status === 'running';

  return (
    <>
      <ScrollView {...scrollProps} contentContainerStyle={[column, styles.content, { paddingBottom: answering ? dock + DOCK_LEAD : insets.bottom + END }]}>
        <Hero view={view} />
        {view.autopayOpen ? (
          <OpenStep title={`AutoPay still open in ${view.upiAppName}`} line={`${name} can still debit your account until you revoke it.`} testID="autopay-open">
            {detail.subscription.upiApp ? <AnswerPill ink low label={`Open ${view.upiAppName}`} onPress={() => void openApp()} /> : null}
            <AnswerPill low label="I revoked it" disabled={busy} onPress={guard(() => tick({ autopay: true }, `AutoPay revoked. ${name} can't charge you now.`))} testID="autopay-revoked" />
          </OpenStep>
        ) : view.planOpen ? (
          <OpenStep title={`Is the plan with ${name} cancelled?`} line="The AutoPay is off, but the plan itself may still be on." testID="plan-open">
            <AnswerPill ink low label="Yes, it's cancelled" disabled={busy} onPress={guard(() => tick({ merchant: true }, `${name} is fully cancelled.`))} />
          </OpenStep>
        ) : null}
        <Tiles view={view} busy={busy} onReminders={guard(() => run(actions.setReminders(id, !detail.subscription.remindersOn), () => haptics.selection()))} remindersOn={detail.subscription.remindersOn} />
        <Charges view={view} />
        {view.cancelled ? <TextLink large label="Restart subscription" disabled={busy} onPress={guard(() => run(actions.restart(id), () => say('success', `${name} is on again. Check its next charge date.`)))} testID="subscription-restart" /> : null}
        {/* The dock leaves after "Keep it", and a kept plan can still be stopped before its charge. */}
        {kept ? <TextLink large label="I cancelled it" disabled={busy} onPress={guard(cancelIt)} testID="detail-cancel-kept" /> : null}
        <TextLink
          large
          destructive
          label="Delete subscription"
          onPress={() => openSheet('delete')}
          testID="subscription-delete"
        />
      </ScrollView>

      {answering ? (
        <Dock height={dock} onHeight={setDock}>
          <AnswerPill tall label="Keep it" disabled={busy} onPress={guard(keep)} testID="detail-keep" />
          <AnswerPill
            tall
            ink
            grow={1.4}
            label="I cancelled it"
            disabled={busy}
            onPress={guard(cancelIt)}
            testID="detail-cancel"
          />
        </Dock>
      ) : null}

      <CancelSheet
        isPresented={sheet === 'cancel'}
        name={name}
        appName={view.upiAppName}
        busy={busy}
        error={sheetError}
        onDismiss={() => setSheet(null)}
        onOpenApp={detail.subscription.upiApp ? () => void openApp() : null}
        onDone={(ticked) => guard(() => stop(ticked))()}
      />
      <Sheet isPresented={sheet === 'delete'} onDismiss={() => setSheet(null)} title={`Delete ${name}?`} subtitle="For one added by mistake. Its reminders go, and charges already recorded stay in their wallets." testID="delete-sheet">
        {sheetError ? <DeleteError text={sheetError} /> : null}
        <PrimaryPill large label="Delete" disabled={busy} onPress={guard(remove)} testID="delete-confirm" />
        <TextLink label="Keep tracking it" onPress={() => setSheet(null)} />
      </Sheet>
      <Toast toast={toast.shown} onHide={() => setToast(({ count }) => ({ count, shown: null }))} testID="subscription-toast" />
    </>
  );
}

function DeleteError({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <AppText variant="body" accessibilityRole="alert" style={{ color: colors.dangerInk }}>
      {text}
    </AppText>
  );
}

/** The two answers, pinned over a fade. They rise in, or fade with Reduce Motion. */
function Dock({ height, onHeight, children }: { height: number; onHeight: (height: number) => void; children: ReactNode }) {
  const { colors, reduceMotion } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const fadeIn = useCrossfadeIn();
  return (
    <Animated.View
      entering={reduceMotion ? fadeIn : FadeInDown.duration(motion.duration.emphasis).easing(motion.easing.standard)}
      exiting={FadeOut.duration(reduceMotion ? motion.duration.reducedFade : motion.duration.standard)}
      style={styles.dock}
    >
      <BottomFade color={colors.canvas} height={height} solidAt={DOCK_SOLID} />
      <View onLayout={(event) => onHeight(event.nativeEvent.layout.height)} style={[column, styles.answers, { paddingTop: 28, paddingBottom: Math.max(insets.bottom + DOCK_INSET, DOCK_BOTTOM) }]}>{children}</View>
    </Animated.View>
  );
}

/** A cancel step not done yet, in amber, with what to do about it. */
function OpenStep({ title, line, children, testID }: { title: string; line: string; children: ReactNode; testID: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={[styles.open, { backgroundColor: colors.card }]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint(colors.warning, tintAlpha.warningTag) }]} />
      <View style={styles.openText}>
        <View style={styles.openIcon}>
          <AlertIcon color={colors.warningInk} size={22} />
        </View>
        <View style={[styles.fill, styles.openWords]}>
          <AppText variant="subsName" accessibilityRole="header" style={{ color: colors.text }}>
            {title}
          </AppText>
          <AppText variant="subsDetail" style={{ color: tint(colors.text, 0.72) }}>
            {line}
          </AppText>
        </View>
      </View>
      <View style={styles.answers}>{children}</View>
    </View>
  );
}

type TilesProps = { view: SubscriptionDetailView; remindersOn: boolean; busy: boolean; onReminders: () => void };

function Tiles({ view, remindersOn, busy, onReminders }: TilesProps) {
  const edit = () => router.navigate({ pathname: '/subscription/[id]/edit', params: { id: view.card.id } });
  return (
    <View style={styles.tiles}>
      <Tile icon={PhoneIcon} label="Pays with" value={view.paysWith} onPress={edit} />
      <Tile icon={WalletIcon} label="Wallet" value={view.wallet} onPress={edit} />
      {view.cancelled ? null : (
        <>
          <Tile icon={BellIcon} value="Remind me" control={<Toggle value={remindersOn} disabled={busy} onValueChange={onReminders} accessibilityLabel="Remind me" testID="remind-toggle" />} />
          <Tile icon={CalendarIcon} label="Calendar" value={view.calendar} onPress={() => router.navigate('/settings')} />
        </>
      )}
    </View>
  );
}

type TileProps = { icon: (props: IconProps) => ReactNode; label?: string; value: string; onPress?: () => void; control?: ReactNode };

function Tile({ icon: IconComponent, label, value, onPress, control }: TileProps) {
  const { colors } = useTheme();
  const lines = useNameLines();
  const box = [styles.tile, { backgroundColor: colors.card }];
  const body = (
    <>
      <View style={styles.tileTop}>
        <IconComponent color={colors.textMuted} size={20} />
        {control ? <View style={styles.tileControl}>{control}</View> : null}
      </View>
      <View>
        {label ? (
          <AppText variant="label" style={{ color: colors.textMuted }}>
            {label}
          </AppText>
        ) : null}
        <AppText variant="cardTitle" style={{ color: colors.text }} numberOfLines={lines}>
          {value}
        </AppText>
      </View>
    </>
  );
  if (!onPress) return <View style={[styles.tileSlot, box]}>{body}</View>;
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} accessibilityHint="Opens where you change it" onPress={onPress} containerStyle={styles.tileSlot} style={box}>
      {body}
    </PressScale>
  );
}

function Charges({ view }: { view: SubscriptionDetailView }) {
  const { colors } = useTheme();
  const [all, setAll] = useState(false);
  const shown = all ? view.charges : view.charges.slice(0, RECENT_CHARGES);
  return (
    <View testID="subscription-charges" style={[styles.charges, { backgroundColor: colors.card }]}>
      <View style={styles.chargesHead}>
        <AppText variant="subsTextStrong" accessibilityRole="header" style={{ color: colors.text }}>
          Charges
        </AppText>
        <AppText variant="subsDetail" style={{ color: colors.textMuted }}>
          {view.total}
        </AppText>
      </View>
      {view.charges.length === 0 ? (
        <AppText variant="subsText" style={[styles.noCharges, { borderTopColor: colors.hairline, color: colors.textMuted }]}>
          No charges yet.
        </AppText>
      ) : null}
      {shown.map((charge) => (
        <PressScale
          key={charge.id}
          accessibilityRole="button"
          accessibilityLabel={`${charge.date}, ${charge.amount}${charge.tag === 'verified' ? ', verified' : charge.tag === 'notVerified' ? ', not verified' : charge.tag === 'cancelled' ? ', cancelled' : ''}${charge.up ? `, ${charge.up} more than before` : ''}`}
          onPress={() => router.navigate({ pathname: '/entry/[id]', params: { id: charge.id } })}
          style={[styles.charge, { borderTopColor: colors.hairline }]}
        >
          <AppText variant="subsText" style={[styles.fill, { color: colors.text }]}>
            {charge.date}
          </AppText>
          {charge.tag ? <StatusTag kind={charge.tag} /> : null}
          {charge.up ? (
            <View style={[styles.up, { backgroundColor: tint(colors.danger, 0.14) }]}>
              <AppText variant="micro" style={[styles.upText, { color: colors.dangerInk }]}>
                {charge.up}
              </AppText>
            </View>
          ) : null}
          <AppText variant="subsName" style={[styles.amount, { color: colors.text }]}>
            {charge.amount}
          </AppText>
        </PressScale>
      ))}
      {shown.length < view.charges.length ? <TextLink large label={`Show all ${view.charges.length} charges`} onPress={() => setAll(true)} testID="charges-all" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  header: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, paddingBottom: 12 },
  content: { gap: 12, paddingTop: 4 },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  open: { borderRadius: radii.hero, padding: 18, gap: 14, overflow: 'hidden' },
  openIcon: { marginTop: 1 },
  openWords: { gap: 2 },
  openText: { flexDirection: 'row', gap: 12 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tileSlot: { flexGrow: 1, flexBasis: '45%' },
  tile: { flexGrow: 1, minHeight: 100, borderRadius: radii.card, padding: 14, paddingLeft: 16, justifyContent: 'space-between', gap: 10 },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 30 },
  // The switch keeps its 44 target in a 30 high row.
  tileControl: { marginVertical: -7 },
  charges: { borderRadius: radii.card, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
  chargesHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingBottom: 8 },
  noCharges: { borderTopWidth: 1, paddingTop: 14, paddingBottom: 12 },
  charge: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1 },
  up: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radii.pill },
  upText: { letterSpacing: 0 },
  amount: { minWidth: 64, textAlign: 'right' },
});
