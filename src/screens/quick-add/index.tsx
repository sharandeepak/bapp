// "Add payment" sheet (Quick add): opened from the Quick Settings tile, the app-icon shortcut or
// `bapp://quick-add`. Type the amount, add a note if you like, then tap a wallet: that tap saves a
// manual debit dated now. Three taps for "₹40 to Travel". Too little in the wallet opens the
// not-enough sheet with "Pay anyway" (SPEC.md F2, A6).
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountInput } from '@/components/amount-input';
import { IconButton } from '@/components/button';
import { CloseIcon } from '@/components/icons';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { TextPillInput } from '@/components/text-pill-input';
import { WalletPickerGrid } from '@/components/wallet-picker-grid';
import { useHaptics } from '@/hooks/use-haptics';
import { type QuickAddResult, useQuickAdd } from '@/hooks/use-quick-add';
import { NotEnoughSheet } from '@/screens/pay/not-enough-sheet';
import { useTheme } from '@/theme';

export function QuickAdd() {
  const { colors, type, spacing } = useTheme();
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
      <StickyHeader scrolled={scroll.scrolled} surface="sheet" safeTop={false} style={{ paddingHorizontal: spacing.gutter, paddingTop: 20, paddingBottom: spacing.cardGap }}>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={[type.screenTitle, styles.grow, { color: colors.text }]}>
            Add payment
          </Text>
          <IconButton icon={CloseIcon} accessibilityLabel="Close" surface="card" compact onPress={close} />
        </View>
      </StickyHeader>
      <ScrollView {...scroll.scrollProps} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: spacing.gutter, paddingTop: 20 - spacing.cardGap, paddingBottom: insets.bottom + spacing.sectionGap, gap: 20 }}>
        {form.wallets.status === 'loading' ? <LoadingState rows={2} bare /> : null}
        {form.wallets.status === 'error' ? <ErrorState bare title="Couldn't load your wallets" line="Your data is still on this phone." onRetry={form.wallets.retry} /> : null}
        {form.wallets.status === 'ready' ? (
          <>
            <AmountInput accessibilityLabel="Amount" text={form.amountText} onChangeText={form.setAmountText} error={form.amountError ?? undefined} autoFocus testID="quick-add-amount" />
            <TextPillInput value={form.note} onChangeText={form.setNote} placeholder="Add a note" accessibilityLabel="Note" maxLength={100} testID="quick-add-note" />
            <Text style={[type.label, { color: colors.textMuted }]}>Tap a wallet to save</Text>
            {form.buttons.length === 0 ? (
              <EmptyState bare neutralIcon title="No wallets yet" line="Add a wallet in Settings, then add the payment." />
            ) : (
              <View pointerEvents={form.saving ? 'none' : 'auto'}>
                <WalletPickerGrid wallets={form.buttons} selectedId={pending} onSelect={pick} role="button" />
              </View>
            )}
            {form.error ? (
              <Text accessibilityRole="alert" style={[type.label, { color: colors.dangerInk }]}>
                {form.error} Tap the wallet again to retry.
              </Text>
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
});
