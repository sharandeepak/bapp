// Entry detail sheet (SPEC.md F5, design `entry-pending`, `entry-confirmed`): the amount, payee and
// UPI ID, an info card (wallet, time, status, verification, UPI ref) and the actions that apply:
// Mark as paid while pending or after a cancel; Cancel payment while pending; Move to another
// wallet and Mark as refunded once paid; Delete, with a confirm, for an expense added by hand.
import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DISPLAY_MIN_SCALE } from '@/components/amount-text';
import { AppText } from '@/components/app-text';
import { IconButton, PrimaryPill, SecondaryPill, TextLink } from '@/components/button';
import { CheckIcon, ClockIcon, CloseIcon, InfoIcon, ResetIcon } from '@/components/icons';
import { Sheet } from '@/components/sheet';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { StatusTag } from '@/components/status-tag';
import { WalletPickerGrid } from '@/components/wallet-picker-grid';
import { type EntryDetailView, useEntryDetail, type VerifyLine } from '@/hooks/use-entry-detail';
import { useHaptics } from '@/hooks/use-haptics';
import { useContentColumn, useTheme } from '@/theme';

type SubSheet = 'none' | 'move' | 'delete';

export function EntryDetail({ entryId }: { entryId: string }) {
  const { colors, spacing } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const detail = useEntryDetail(entryId);
  const [sheet, setSheet] = useState<SubSheet>('none');

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  /**
   * Runs one entry action with one haptic: `haptic` on the tap, or `onDone` once it succeeds (a
   * confirmed payment). A failure fires the error haptic and keeps the sheet open.
   */
  const act = async (run: () => Promise<unknown>, haptic?: () => void, onDone?: () => void) => {
    // `busy` lags a re-render: a second tap before it would read its ignored run as a failure.
    if (all.some((a) => a.isRunning())) return;
    haptic?.();
    const done = (await run()) !== undefined;
    if (!done) {
      haptics.notify('error');
      return;
    }
    onDone?.();
    setSheet('none');
    close();
  };

  const all = [detail.markPaid, detail.cancel, detail.refund, detail.move, detail.remove];
  const failed = all.find((a) => a.state.status === 'error');
  const busy = all.some((a) => a.state.status === 'running');

  return (
    <View testID="entry-detail-screen" style={[styles.fill, { backgroundColor: colors.sheet }]}>
      <ScrollView contentContainerStyle={[column, { paddingTop: 36, paddingBottom: insets.bottom + spacing.sectionGap, gap: spacing.sectionGap }]}>
        {detail.state.status === 'loading' ? <LoadingState rows={3} bare /> : null}
        {detail.state.status === 'error' ? (
          detail.notFound ? (
            <EmptyState bare title="Entry not found" line={detail.state.error.message} icon={InfoIcon} neutralIcon />
          ) : (
            <ErrorState bare title="Couldn't load this entry" line="Your data is still on this phone." onRetry={detail.retry} />
          )
        ) : null}
        {detail.state.status === 'ready' ? (
          <>
            <Summary view={detail.state.view} />
            <InfoCard view={detail.state.view} />
            <View style={styles.actions}>
              {detail.state.view.actions.canMarkPaid ? (
                <SecondaryPill label="Mark as paid" icon={CheckIcon} surface="card" disabled={busy} style={styles.stretch} onPress={() => act(() => detail.markPaid.run(), undefined, () => haptics.notify('success'))} testID="entry-mark-paid" />
              ) : null}
              {detail.state.view.actions.canCancel ? (
                <TextLink label="Cancel payment" destructive disabled={busy} onPress={() => act(() => detail.cancel.run(), () => haptics.impact('light'))} testID="entry-cancel" />
              ) : null}
              {detail.state.view.actions.canMove ? (
                <SecondaryPill
                  label="Move to another wallet"
                  surface="card"
                  disabled={busy}
                  style={styles.stretch}
                  onPress={() => {
                    haptics.impact('light');
                    setSheet('move');
                  }}
                  testID="entry-move"
                />
              ) : null}
              {detail.state.view.actions.canRefund ? (
                <SecondaryPill label="Mark as refunded" icon={ResetIcon} surface="card" disabled={busy} style={styles.stretch} onPress={() => act(() => detail.refund.run(), () => haptics.impact('light'))} testID="entry-refund" />
              ) : null}
              {detail.state.view.actions.canDelete ? (
                <TextLink
                  label="Delete expense"
                  destructive
                  disabled={busy}
                  onPress={() => {
                    haptics.impact('light');
                    setSheet('delete');
                  }}
                  testID="entry-delete"
                />
              ) : null}
              {failed?.state.status === 'error' ? <ErrorLine text={failed.state.error.message} /> : null}
            </View>
          </>
        ) : null}
      </ScrollView>
      <View style={styles.close}>
        <IconButton icon={CloseIcon} accessibilityLabel="Close" surface="card" compact onPress={close} />
      </View>

      <Sheet isPresented={sheet === 'move'} onDismiss={() => setSheet('none')} title="Move to" subtitle={detail.moveSubtitle} testID="move-sheet">
        <WalletPickerGrid
          wallets={detail.moveTargets}
          onSelect={(id) => {
            if (busy) return;
            act(() => detail.move.run(id), () => haptics.selection());
          }}
        />
        {detail.move.state.status === 'error' ? <ErrorLine text={detail.move.state.error.message} /> : null}
      </Sheet>
      <Sheet isPresented={sheet === 'delete'} onDismiss={() => setSheet('none')} title="Delete this expense?" subtitle="The money goes back to its wallet. This can't be undone." testID="delete-sheet">
        {detail.remove.state.status === 'error' ? <ErrorLine text={detail.remove.state.error.message} /> : null}
        <PrimaryPill label="Delete expense" disabled={busy} onPress={() => act(() => detail.remove.run(), () => haptics.impact('heavy'))} testID="entry-delete-confirm" />
        <View style={styles.centre}>
          <TextLink label="Keep it" onPress={() => setSheet('none')} />
        </View>
      </Sheet>
    </View>
  );
}

function Summary({ view }: { view: EntryDetailView }) {
  const { colors } = useTheme();
  return (
    <View style={styles.summary}>
      <AppText
        variant="display"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={DISPLAY_MIN_SCALE}
        style={[{ color: view.struck ? colors.textMuted : view.isIn ? colors.successInk : colors.text }, view.struck && styles.struck]}
        testID="entry-amount"
      >
        {view.amountLabel}
      </AppText>
      <AppText variant="cardTitle" accessibilityRole="header" style={[styles.centreText, styles.title, { color: colors.text }]}>
        {view.title}
      </AppText>
      {view.subtitle ? (
        <AppText variant="label" style={[styles.centreText, { color: colors.textMuted }]}>
          {view.subtitle}
        </AppText>
      ) : null}
      {view.note ? (
        <AppText variant="body" style={[styles.centreText, { color: colors.textMuted }]}>
          {view.note}
        </AppText>
      ) : null}
    </View>
  );
}

function InfoCard({ view }: { view: EntryDetailView }) {
  const { colors, type, radii, size } = useTheme();
  const dot = colors.wallet[view.wallet.accent];
  return (
    <View style={[styles.card, { backgroundColor: colors.cardAlt, borderRadius: radii.tile }]}>
      <InfoRow label="Wallet">
        <View style={[styles.walletChip, { backgroundColor: colors.sheet, borderRadius: radii.pill }]}>
          <AppText variant="micro" style={size.emoji.sm} maxFontSizeMultiplier={1}>
            {view.wallet.emoji}
          </AppText>
          <AppText variant="label" style={[styles.walletName, { color: colors.text, fontFamily: type.micro.fontFamily }]} numberOfLines={1}>
            {view.wallet.name}
          </AppText>
          <View style={[styles.dot, { backgroundColor: dot }]} />
        </View>
      </InfoRow>
      <InfoRow label="Time">
        <AppText variant="body" style={{ color: colors.text }}>
          {view.time}
        </AppText>
      </InfoRow>
      <InfoRow label="Status" last={!view.verify && !view.upiRef}>
        {view.statusText ? (
          <AppText variant="body" style={{ color: view.isIn ? colors.successInk : colors.text }}>
            {view.statusText}
          </AppText>
        ) : null}
        {view.tag ? <StatusTag kind={view.tag} /> : null}
      </InfoRow>
      {view.verify ? <Verify line={view.verify} last={!view.upiRef} /> : null}
      {view.upiRef ? (
        <InfoRow label="UPI ref" last>
          <AppText variant="body" style={{ color: colors.text, letterSpacing: 1 }} selectable>
            {view.upiRef}
          </AppText>
        </InfoRow>
      ) : null}
    </View>
  );
}

function InfoRow({ label, children, last }: { label: string; children: ReactNode; last?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, !last && { borderBottomWidth: 1, borderBottomColor: colors.hairline }]}>
      <AppText variant="label" style={{ color: colors.textMuted }}>
        {label}
      </AppText>
      <View style={styles.rowValue}>{children}</View>
    </View>
  );
}

function Verify({ line, last }: { line: VerifyLine; last: boolean }) {
  const { colors, type } = useTheme();
  const color = line.tone === 'success' ? colors.successInk : line.tone === 'warning' ? colors.warningInk : colors.textMuted;
  const Icon = line.tone === 'success' ? CheckIcon : line.tone === 'warning' ? ClockIcon : InfoIcon;
  return (
    <View style={[styles.verify, !last && { borderBottomWidth: 1, borderBottomColor: colors.hairline }]}>
      <Icon color={color} size={18} />
      <AppText variant="label" style={[styles.grow, { color, fontFamily: type.micro.fontFamily }]}>
        {line.text}
      </AppText>
    </View>
  );
}

function ErrorLine({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <AppText variant="label" accessibilityRole="alert" style={[styles.centreText, { color: colors.dangerInk }]}>
      {text}
    </AppText>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  summary: { alignItems: 'center' },
  centreText: { textAlign: 'center' },
  title: { marginTop: 6 },
  centre: { alignItems: 'center' },
  struck: { textDecorationLine: 'line-through' },
  card: { paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, gap: 12 },
  rowValue: { flexShrink: 1, alignItems: 'flex-end' },
  walletChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingLeft: 8, paddingRight: 10 },
  walletName: { flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  verify: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  actions: { gap: 12, alignItems: 'center' },
  stretch: { alignSelf: 'stretch' },
  close: { position: 'absolute', top: 16, right: 16 },
});
