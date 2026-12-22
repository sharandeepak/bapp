// Pay (SPEC.md section 4 steps 3 and 4, F2; design keys `pay`, `pay-locked`, `pay-notenough`,
// `pay-apps`, `pay-opening`). One screen with everything in view: the payee, the amount, the
// wallets, "Pay ₹200 with GPay" and an in-app keypad. The amount and the wallet go in either order.
// The hook writes the pending hold and opens the app; this screen renders each phase and goes Home
// once the app has opened.
import { router, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, ScrollView, type ScrollViewInstance, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountDisplay } from '@/components/amount-display';
import { AppText } from '@/components/app-text';
import { IconButton, PrimaryPill } from '@/components/button';
import { displayINR } from '@/components/format';
import { BackIcon, InfoIcon } from '@/components/icons';
import { Keypad } from '@/components/keypad';
import { Sheet } from '@/components/sheet';
import { ErrorState, LoadingState } from '@/components/states';
import { Toast, type ToastMessage } from '@/components/toast';
import { UpiAppLogo, UpiAppPicker } from '@/components/upi-app';
import { type Payee, usePay, type PayView } from '@/hooks/use-pay';
import type { KeypadKey } from '@/lib/keypad';
import { keypadLayoutFor } from '@/lib/layout';
import { useContentColumn, useLayout, useTheme } from '@/theme';

import { AllWalletsSheet } from './all-wallets-sheet';
import { NotEnoughSheet, payNotEnough } from './not-enough-sheet';
import { isOverlayShown, OpeningOverlay } from './opening-overlay';
import { PayNote } from './pay-note';
import { appDisplay } from './upi-app-display';
import { WalletChoice } from './wallet-choice';

type Props = { raw: string };

/** Pops back to Scan, or opens it when Pay did not come from there. */
const goToScan = () => router.dismissTo('/scan');
const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

type OpenSheet = 'wallets' | 'apps' | null;

export function Pay({ raw }: Props) {
  const { colors } = useTheme();
  const { gutter } = useLayout();
  const column = useContentColumn();
  const pay = usePay(raw);
  const { state } = pay;
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const phase = state.status === 'ready' ? state.view.phase : null;

  // A save failure shows once as an error toast; Pay can be tapped again.
  const [lastPhase, setLastPhase] = useState(phase);
  const [failures, setFailures] = useState(0);
  if (phase !== lastPhase) {
    setLastPhase(phase);
    if (phase?.name === 'failed') {
      setFailures(failures + 1);
      setToast({ id: failures + 1, text: phase.message, kind: 'error' });
    }
  }

  // The hold is saved and the app is about to open: going back now would keep the hold with no payment made.
  usePreventRemove(state.status === 'ready' && state.view.isLeaving, () => {});

  // The UPI app opened: the SMS matcher takes it from here (section 5).
  const handedOff = phase?.name === 'opened';
  useEffect(() => {
    if (handedOff) router.dismissTo('/');
  }, [handedOff]);

  // The sheets are native windows, so an open note's keyboard would stay up over them.
  const openSheet = (next: OpenSheet) => {
    Keyboard.dismiss();
    setSheet(next);
  };
  const covered = state.status === 'ready' && isOverlayShown(state.view);

  return (
    <View testID="pay-screen" style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <View style={styles.fill} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={covered} aria-hidden={covered}>
        <PayHeader payee={pay.payee} />

        {state.status === 'loading' ? <LoadingState rows={4} testID="pay-loading" /> : null}
        {state.status === 'error' ? (
          <View style={[column, { paddingVertical: gutter }]}>
            {/* No payee means the QR itself is unusable: reading it again cannot help, scanning can. */}
            {pay.payee ? (
              <ErrorState title={state.error.message} line="Your wallets did not load." onRetry={pay.retry} testID="pay-error" />
            ) : (
              <ErrorState title={state.error.message} line="Go back and scan the shop's QR." retryLabel="Scan again" onRetry={goToScan} testID="pay-error" />
            )}
          </View>
        ) : null}
        {state.status === 'ready' ? <PayForm view={state.view} pay={pay} onOpenSheet={openSheet} /> : null}
      </View>
      {state.status === 'ready' ? (
        <>
          <OpeningOverlay view={state.view} onDone={() => router.dismissTo('/')} />
          <AllWalletsSheet
            isPresented={sheet === 'wallets'}
            view={state.view}
            onDismiss={() => setSheet(null)}
            onSelect={(id) => {
              pay.selectWallet(id);
              setSheet(null);
            }}
          />
          <Sheet isPresented={sheet === 'apps'} onDismiss={() => setSheet(null)} title="Pay with" testID="pay-apps-sheet">
            <AppPicker
              view={state.view}
              onSelect={(id) => {
                pay.chooseApp(id);
                setSheet(null);
              }}
            />
          </Sheet>
          <NotEnoughSheet
            notEnough={payNotEnough(state.view.phase)}
            onPayAnyway={() => void pay.payAnyway()}
            onCancel={pay.backToEditing}
            cancelLabel="Pick another wallet"
          />
        </>
      ) : null}
      <Toast toast={toast} onHide={() => setToast(null)} testID="pay-toast" />
    </View>
  );
}

/** Who gets the money, as the QR says it. The name is not verified, so nothing here claims that. */
function PayHeader({ payee }: { payee: Payee | null }) {
  const { colors } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, column, { paddingTop: insets.top + 8 }]}>
      <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={goBack} />
      <View style={styles.payee}>
        <AppText variant="screenTitle" accessibilityRole="header" style={{ color: colors.text }} numberOfLines={1} testID="pay-payee">
          {payee?.name ?? 'Pay'}
        </AppText>
        {payee?.upiId ? (
          <AppText variant="label" style={{ color: colors.textDetail }} numberOfLines={1} ellipsizeMode="middle">
            {payee.upiId}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

type PayFormProps = {
  view: PayView;
  pay: ReturnType<typeof usePay>;
  onOpenSheet: (sheet: OpenSheet) => void;
};

function PayForm({ view, pay, onOpenSheet }: PayFormProps) {
  const { colors, reduceMotion } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { keyHeight, shortWindow } = keypadLayoutFor(height - insets.top - insets.bottom);
  const { amount, app, appName, isLeaving } = view;

  const payAmount = amount.value !== null ? `Pay ${displayINR(amount.value)}` : 'Pay';
  const label = isLeaving ? `Opening ${appName ?? 'your UPI app'}…` : appName ? `${payAmount} with ${appName}` : payAmount;
  const amountError = amount.error ?? (view.nudge === 'amount' ? 'Enter an amount first' : null);

  // On a short window the last wallets scroll into view and push the amount and the "Pay from" line
  // out. Typing a digit or tapping Pay with something missing scrolls back, so both are seen.
  const scroller = useRef<ScrollViewInstance>(null);
  const [blockedTaps, setBlockedTaps] = useState(0);
  const { nudge } = view;
  useEffect(() => {
    if (nudge !== null) scroller.current?.scrollTo({ y: 0, animated: !reduceMotion });
  }, [nudge, blockedTaps, reduceMotion]);

  const onKey = (key: KeypadKey) => {
    scroller.current?.scrollTo({ y: 0, animated: !reduceMotion });
    pay.pressKey(key);
  };
  const onPay = () => {
    Keyboard.dismiss();
    if (!view.canPay) setBlockedTaps((n) => n + 1);
    void pay.pay();
  };

  return (
    <>
      {/* The amount takes the spare height. On a short window or at a large font size this part scrolls; Pay and the keypad stay put. */}
      <ScrollView ref={scroller} style={styles.fill} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, column]}>
        <View style={styles.amount}>
          {amount.locked && amount.value !== null ? (
            <AmountDisplay locked amount={amount.value} testID="pay-amount-locked" />
          ) : (
            <AmountDisplay text={amount.text} compact={shortWindow} testID="pay-amount" />
          )}
          {amount.locked ? (
            <AppText variant="label" style={{ color: colors.textDetail }}>
              Amount set by the shop
            </AppText>
          ) : null}
          {/* Always mounted: TalkBack reads a live region only when text arrives in one it already knows. */}
          <View accessibilityLiveRegion="polite" collapsable={false}>
            {amountError ? (
              <AppText variant="label" style={[styles.centre, { color: colors.dangerInk }]} testID="pay-amount-error">
                {amountError}
              </AppText>
            ) : null}
          </View>
          <PayNote note={view.note} onChange={pay.setNote} />
        </View>
        <WalletChoice
          view={view}
          onSelect={(id) => {
            Keyboard.dismiss();
            pay.selectWallet(id);
          }}
          onOpenAll={() => onOpenSheet('wallets')}
        />
      </ScrollView>

      <View style={[styles.footer, column, { paddingBottom: insets.bottom + 12 }]}>
        {view.scanAgain ? (
          <View style={styles.scanNote} testID="pay-scan-note">
            <InfoIcon color={colors.text} size={20} />
            <AppText variant="label" style={[styles.fill, { color: colors.text }]}>
              {`You'll scan the shop's QR again in ${appName}. It doesn't let bapp fill in the payment.`}
            </AppText>
          </View>
        ) : null}
        <PrimaryPill
          label={label}
          onPress={onPay}
          dimmed={!view.canPay}
          accessibilityHint={view.canPay ? undefined : 'Needs an amount and a wallet first'}
          leading={app ? { node: <UpiAppLogo app={appDisplay(app, appName)} size={40} /> } : undefined}
          trailing={view.apps.length > 1 && !isLeaving ? { accessibilityLabel: 'Switch UPI app', onPress: () => onOpenSheet('apps') } : undefined}
          testID="pay-button"
        />
        {amount.locked ? null : <Keypad onKey={onKey} keyHeight={keyHeight} testID="pay-keypad" />}
      </View>
    </>
  );
}

function AppPicker({ view, onSelect }: { view: PayView; onSelect: (id: PayView['apps'][number]['id']) => void }) {
  return (
    <UpiAppPicker
      apps={view.apps.map((a) => appDisplay(a.id, a.name))}
      selectedId={view.app ?? ''}
      onSelect={(id) => {
        const app = view.apps.find((a) => a.id === id);
        if (app) onSelect(app.id);
      }}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 4 },
  payee: { flex: 1, minWidth: 0 },
  content: { flexGrow: 1 },
  amount: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', minHeight: 84 },
  centre: { textAlign: 'center' },
  footer: { paddingTop: 12, gap: 12 },
  scanNote: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
});
