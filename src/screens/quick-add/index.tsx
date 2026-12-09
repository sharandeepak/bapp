// "Add payment" sheet (Quick add): opened from the Quick Settings tile, the app-icon shortcut or
// `bapp://quick-add`. Type the amount, add a note if you like, then tap a wallet: that tap saves a
// manual debit dated now. Three taps for "₹40 to Travel". Too little in the wallet opens the
// not-enough sheet with "Pay anyway" (SPEC.md F2, A6).
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountInput } from '@/components/amount-input';
import { AppText } from '@/components/app-text';
import { IconButton } from '@/components/button';
import { CloseIcon } from '@/components/icons';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { TextPillInput } from '@/components/text-pill-input';
import { WalletPickerGrid } from '@/components/wallet-picker-grid';
import { useHaptics } from '@/hooks/use-haptics';
import { type QuickAddResult, useQuickAdd } from '@/hooks/use-quick-add';
import { NotEnoughSheet } from '@/screens/pay/not-enough-sheet';
import { useLayout, useTheme } from '@/theme';

export function QuickAdd() {
  const { colors, spacing } = useTheme();
  const { gutter, contentMaxWidth } = useLayout();
  const insets = useSafeAreaInsets();
  const scroll = useScrolled();
  const haptics = useHaptics();
  const form = useQuickAdd();

  // On a cold start the root layout's anchor puts Home under the sheet, so back lands there. The
  // replace covers a stack with nothing under it all the same.
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const onSaved = (result: QuickAddResult, haptic: boolean) => {
    if (result === 'added') {
      if (haptic) haptics.notify('success');
      close();
    } else if (result === 'not-enough') haptics.notify('warning');
    else if (result === 'failed') haptics.notify('error');
  };

  const pick = async (walletId: string) => onSaved(await form.save(walletId), true);

  // SPEC.md section 9: "Pay anyway" is the warning haptic, and that is the one haptic for this tap.
  const payAnyway = async () => {
    haptics.notify('warning');
    onSaved(await form.payAnyway(), false);
  };

  const notEnough = form.phase.name === 'not-enough' ? form.phase : null;
  const pending = notEnough?.walletId ?? null;

  return (
    <View testID="quick-add-screen" style={[styles.fill, { backgroundColor: colors.sheet }]}>
      <StickyHeader scrolled={scroll.scrolled} surface="sheet" safeTop={false} style={{ paddingHorizontal: gutter, paddingTop: 20, paddingBottom: spacing.cardGap }}>
        <View style={[styles.titleRow, styles.column, { maxWidth: contentMaxWidth ?? undefined }]}>
          <AppText variant="screenTitle" accessibilityRole="header" style={[styles.grow, { color: colors.text }]}>
            Add payment
          </AppText>
          <IconButton icon={CloseIcon} accessibilityLabel="Close" surface="card" compact onPress={close} />
        </View>
      </StickyHeader>
      <ScrollView {...scroll.scrollProps} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.column, { maxWidth: contentMaxWidth ?? undefined, paddingHorizontal: gutter, paddingTop: 20 - spacing.cardGap, paddingBottom: insets.bottom + spacing.sectionGap, gap: 20 }]}>
        {form.wallets.status === 'loading' ? <LoadingState rows={2} bare /> : null}
        {form.wallets.status === 'error' ? <ErrorState bare title="Couldn't load your wallets" line="Your data is still on this phone." onRetry={form.wallets.retry} /> : null}
        {form.wallets.status === 'ready' ? (
          <>
            <AmountInput accessibilityLabel="Amount" text={form.amountText} onChangeText={form.setAmountText} error={form.amountError ?? undefined} autoFocus testID="quick-add-amount" />
            <TextPillInput value={form.note} onChangeText={form.setNote} placeholder="Add a note" accessibilityLabel="Note" maxLength={100} testID="quick-add-note" />
            <AppText variant="label" style={{ color: colors.textMuted }}>
              Tap a wallet to save
            </AppText>
            {form.buttons.length === 0 ? (
              <EmptyState bare neutralIcon title="No wallets yet" line="Add a wallet in Settings, then add the payment." />
            ) : (
              <View pointerEvents={form.saving ? 'none' : 'auto'}>
                <WalletPickerGrid wallets={form.buttons} selectedId={pending} onSelect={pick} role="button" />
              </View>
            )}
            {form.error ? (
              <AppText variant="label" accessibilityRole="alert" style={{ color: colors.dangerInk }}>
                {form.error} Tap the wallet again to retry.
              </AppText>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <NotEnoughSheet
        notEnough={notEnough ? { walletName: notEnough.walletName, shortfall: notEnough.shortfall, overspendBy: notEnough.overspendBy } : null}
        onPayAnyway={payAnyway}
        onCancel={form.backToEditing}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  /** Centred content column, capped at `useLayout().contentMaxWidth` on wide windows. */
  column: { width: '100%', alignSelf: 'center' },
});
