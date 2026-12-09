// Pay (SPEC.md section 4 steps 3 and 4, F2; design keys `pay`, `pay-locked`, `pay-notenough`,
// `pay-apps`, `pay-opening`). Merchant card, amount, wallet chips, what's left, note and
// "Remember", then "Pay ₹200 with GPay", which opens the app with the payee and amount filled in
// (Paytm and PhonePe take neither a link nor an image, so for them Pay opens the app to scan). Under
// it, "Scan in CRED instead" (link apps only) and "Share QR instead". The hook writes the pending hold and opens the app; this screen renders each phase
// and goes Home once the hand-off is done.
import { router } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { IconButton, PrimaryPill, TextLink } from '@/components/button';
import { Checkbox } from '@/components/checkbox';
import { WalletChip } from '@/components/chips';
import { AmountInput } from '@/components/amount-input';
import { displayINR } from '@/components/format';
import { BackIcon } from '@/components/icons';
import { MerchantCard } from '@/components/merchant-card';
import { Notch } from '@/components/shapes';
import { Sheet } from '@/components/sheet';
import { ErrorState, LoadingState } from '@/components/states';
import { TextPillInput } from '@/components/text-pill-input';
import { Toast, type ToastMessage } from '@/components/toast';
import { UpiAppLogo, UpiAppPicker } from '@/components/upi-app';
import { WalletPickerGrid } from '@/components/wallet-picker-grid';
import { usePay, type PayView } from '@/hooks/use-pay';
import { useWalletList } from '@/hooks/use-wallets';
import { useLayout, useTheme } from '@/theme';

import { NotEnoughSheet, payNotEnough } from './not-enough-sheet';
import { OpeningOverlay } from './opening-overlay';
import { appDisplay } from './upi-app-display';

type Props = { raw: string };

type OpenSheet = 'wallets' | 'apps' | null;

/** Scroll padding under the last field before the footer has measured itself. */
const FOOTER_FALLBACK = 170;
/** Space between the last field and the top of the footer. */
const FOOTER_CLEARANCE = 20;

export function Pay({ raw }: Props) {
  const { colors } = useTheme();
  const { gutter, contentMaxWidth } = useLayout();
  const insets = useSafeAreaInsets();
  const pay = usePay(raw);
  const walletList = useWalletList();
  const walletViews = walletList.state.status === 'ready' ? walletList.state.data : [];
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

  // The UPI app opened or the QR was shared: the SMS matcher takes it from here (section 5).
  const handedOff = phase?.name === 'opened' || (phase?.name === 'shared' && phase.shared);
  useEffect(() => {
    if (handedOff) router.dismissTo('/');
  }, [handedOff]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <View testID="pay-screen" style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <View style={[styles.header, styles.column, { maxWidth: contentMaxWidth ?? undefined, paddingTop: insets.top + 12, paddingHorizontal: gutter }]}>
        <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={back} />
        <AppText variant="screenTitle" accessibilityRole="header" style={{ color: colors.text }}>
          Pay
        </AppText>
        <View style={styles.headerSpacer} />
      </View>

      {state.status === 'loading' ? <LoadingState rows={4} testID="pay-loading" /> : null}
      {state.status === 'error' ? (
        <View style={[styles.column, { maxWidth: contentMaxWidth ?? undefined, padding: gutter }]}>
          <ErrorState title={state.error.message} line="Scan the QR again, or try once more." onRetry={pay.retry} testID="pay-error" />
        </View>
      ) : null}
      {state.status === 'ready' ? <PayForm view={state.view} pay={pay} onOpenSheet={setSheet} noLimitIds={walletViews.filter((w) => !w.hasLimit).map((w) => w.id)} /> : null}

      {state.status === 'ready' ? (
        <>
          <OpeningOverlay view={state.view} onDone={() => router.dismissTo('/')} />
          <Sheet isPresented={sheet === 'wallets'} onDismiss={() => setSheet(null)} title="Pay from" subtitle={state.view.merchant.name} testID="pay-wallet-sheet">
            {walletList.state.status === 'ready' ? (
              <WalletPickerGrid
                wallets={walletViews.map((w) => ({
                  id: w.id,
                  emoji: w.icon,
                  name: w.name,
                  amount: w.hasLimit ? w.available : w.spentThisPeriod,
                  noLimit: !w.hasLimit,
                  isOverspent: w.isOverspent,
                }))}
                selectedId={state.view.selectedWalletId}
                onSelect={(id) => {
                  pay.selectWallet(id);
                  setSheet(null);
                }}
              />
            ) : walletList.state.status === 'error' ? (
              <ErrorState bare title="Couldn't load wallets" line={walletList.state.error.message} onRetry={walletList.retry} />
            ) : (
              <LoadingState bare rows={2} />
            )}
          </Sheet>
          <Sheet isPresented={sheet === 'apps'} onDismiss={() => setSheet(null)} title="Pay with" subtitle="You'll finish the payment in this app." testID="pay-apps-sheet">
            <AppPicker
              view={state.view}
              onSelect={(id) => {
                pay.chooseApp(id);
                setSheet(null);
              }}
            />
          </Sheet>
          <NotEnoughSheet notEnough={payNotEnough(state.view.phase)} onPayAnyway={() => void pay.payAnyway()} onCancel={pay.backToEditing} />
        </>
      ) : null}
      <Toast toast={toast} onHide={() => setToast(null)} testID="pay-toast" />
    </View>
  );
}

type PayActions = ReturnType<typeof usePay>;

type PayFormProps = {
  view: PayView;
  pay: PayActions;
  onOpenSheet: (sheet: OpenSheet) => void;
  /** Wallets with no monthly amount ("Other"): the line shows no "left". */
  noLimitIds: string[];
};

function PayForm({ view, pay, onOpenSheet, noLimitIds }: PayFormProps) {
  const { colors, type, spacing, radii, reduceMotion } = useTheme();
  const { gutter, contentMaxWidth } = useLayout();
  const insets = useSafeAreaInsets();
  const selected = view.wallets.find((w) => w.id === view.selectedWalletId) ?? null;
  const noLimit = selected !== null && noLimitIds.includes(selected.id);
  const chipScroll = useRef<ScrollViewInstance>(null);
  const chipX = useRef<Record<string, number>>({});
  const selectedId = view.selectedWalletId;
  const revealChip = (id: string | null) => {
    const x = id ? chipX.current[id] : undefined;
    if (x !== undefined)
      chipScroll.current?.scrollTo({
        x: Math.max(0, x - spacing.cardPadding),
        animated: !reduceMotion,
      });
  };
  // Keep the selected chip in view, such as "Other" preselected at the end of the row.
  const revealSelected = useEffectEvent(() => revealChip(selectedId));
  useEffect(() => revealSelected(), [selectedId]);
  const saving = view.phase.name === 'saving';
  const amountLabel = view.amount.value !== null && view.amount.value > 0 ? `Pay ${displayINR(view.amount.value)}` : 'Pay';
  const payLabel = view.appName ? `${amountLabel} with ${view.appName}` : amountLabel;
  const scanLabel = `Scan in ${view.appName ?? 'your UPI app'} instead`;
  // The footer floats over the form and grows when its links wrap to two lines (always on a
  // 360-wide phone), so the form's bottom padding follows the footer's measured height.
  const [footerHeight, setFooterHeight] = useState(0);

  return (
    <>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          styles.column,
          {
            maxWidth: contentMaxWidth ?? undefined,
            paddingHorizontal: gutter,
            paddingBottom: footerHeight > 0 ? footerHeight + FOOTER_CLEARANCE : FOOTER_FALLBACK + insets.bottom,
          },
        ]}
      >
        <MerchantCard initials={view.merchant.initials} name={view.merchant.name} upiId={view.merchant.upiId} onChangeWallet={() => onOpenSheet('wallets')} testID="pay-merchant" />

        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderRadius: radii.card,
              padding: spacing.cardPadding,
            },
          ]}
        >
          <Notch />
          <AppText variant="cardTitle" style={{ color: colors.text }}>
            Amount
          </AppText>
          {view.amount.locked && view.amount.value !== null ? (
            <AmountInput locked amount={view.amount.value} note="Amount set by the shop" accessibilityLabel="Amount" testID="pay-amount-locked" />
          ) : (
            <AmountInput
              text={view.amount.text}
              onChangeText={pay.setAmountText}
              error={view.amount.error ?? undefined}
              autoFocus
              accessibilityLabel="Amount"
              testID="pay-amount"
            />
          )}

          <ScrollView
            ref={chipScroll}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsRow}
            contentContainerStyle={[styles.chips, { paddingHorizontal: spacing.cardPadding }]}
          >
            {view.wallets.map((w) => (
              <View
                key={w.id}
                onLayout={(event) => {
                  chipX.current[w.id] = event.nativeEvent.layout.x;
                  if (w.id === selectedId) revealChip(w.id);
                }}
              >
                <WalletChip
                  emoji={w.icon}
                  name={w.name}
                  accent={w.colorKey}
                  selected={w.id === view.selectedWalletId}
                  onPress={() => pay.selectWallet(w.id)}
                  surface="card"
                  testID={`pay-chip-${w.name}`}
                />
              </View>
            ))}
          </ScrollView>

          {selected ? (
            <AppText variant="label" style={{ color: colors.textMuted }} testID="pay-left-line">
              {noLimit ? `${selected.name} has no limit.` : `${selected.name}: ${displayINR(selected.available)} left.`}
              {view.quote && view.amount.value !== null && !noLimit ? (
                <AppText
                  variant="label"
                  style={{
                    fontFamily: type.amount.fontFamily,
                    color: view.quote.isEnough ? colors.text : colors.dangerInk,
                  }}
                >
                  {` After this: ${displayINR(view.quote.leftAfter)}.`}
                </AppText>
              ) : null}
            </AppText>
          ) : (
            <AppText variant="label" style={{ color: colors.textMuted }}>
              Pick a wallet to pay from.
            </AppText>
          )}

          <TextPillInput value={view.note} onChangeText={pay.setNote} placeholder="Add a note" accessibilityLabel="Note" maxLength={80} testID="pay-note" />

          {selected ? <Checkbox checked={view.remember} onChange={pay.setRemember} label={`Remember ${selected.name} for this merchant`} testID="pay-remember" /> : null}
        </View>
      </ScrollView>

      <View
        onLayout={(event) => setFooterHeight(Math.ceil(event.nativeEvent.layout.height))}
        style={[
          styles.footer,
          {
            paddingHorizontal: gutter,
            paddingBottom: insets.bottom + 26,
            backgroundColor: colors.canvas,
          },
        ]}
      >
        <View style={[styles.column, styles.footerColumn, { maxWidth: contentMaxWidth ?? undefined }]}>
          <PrimaryPill
          label={saving ? 'Saving…' : payLabel}
          onPress={() => void pay.pay()}
          disabled={!view.canPay || saving}
          leading={
            view.app
              ? {
                  node: <UpiAppLogo app={appDisplay(view.app, view.appName)} size={40} />,
                }
              : undefined
          }
          trailing={
            view.apps.length > 1
              ? {
                  accessibilityLabel: 'Switch UPI app',
                  onPress: () => onOpenSheet('apps'),
                }
              : undefined
          }
          testID="pay-button"
          />
          <View style={styles.links}>
            {view.prefill ? <TextLink label={scanLabel} onPress={() => void pay.scanInstead()} disabled={!view.canPay || saving} testID="pay-scan" /> : null}
            {view.canShare ? <TextLink label="Share QR instead" onPress={() => void pay.shareInstead()} disabled={!view.canPay || saving} testID="pay-share" /> : null}
          </View>
        </View>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
  },
  headerSpacer: { width: 48, height: 48 },
  content: { gap: 12, paddingTop: 12 },
  card: { position: 'relative', gap: 16 },
  chipsRow: { marginHorizontal: -20 },
  chips: { gap: 8 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 20,
  },
  footerColumn: { gap: 4 },
  /** Centred content column, capped at `useLayout().contentMaxWidth` on wide windows. */
  column: { width: '100%', alignSelf: 'center' },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 8 },
});
