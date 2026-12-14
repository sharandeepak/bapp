// Add expense sheet (SPEC.md F6, design `add`): amount, wallet chips, note, a day from the 1st of
// this month to today, and "Add expense". Too little in the wallet opens the not-enough sheet
// with "Pay anyway" (SPEC.md F2, A6).
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountInput } from '@/components/amount-input';
import { AppText } from '@/components/app-text';
import { IconButton, PrimaryPill, TextLink } from '@/components/button';
import { FilterChip, WalletChip } from '@/components/chips';
import { AlertIcon, CloseIcon } from '@/components/icons';
import { Sheet } from '@/components/sheet';
import { ErrorState, LoadingState } from '@/components/states';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { TextPillInput } from '@/components/text-pill-input';
import { useAddExpenseForm } from '@/hooks/use-add-expense-form';
import { useHaptics } from '@/hooks/use-haptics';
import { tint, useContentColumn, useTheme } from '@/theme';

const WARNING_TINT = 0.22;

export function AddExpense({ walletId }: { walletId?: string }) {
  const { colors, spacing } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const scroll = useScrolled();
  const haptics = useHaptics();
  const form = useAddExpenseForm(walletId);
  const [dayPicker, setDayPicker] = useState(false);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  // `busy`: a second tap landed while the first save runs. The first tap's result drives the
  // screen, so this one does nothing. `invalid` shows its message inline with no haptic.
  const onResult = (result: 'busy' | 'invalid' | 'failed' | 'not-enough' | 'added') => {
    if (result === 'added') close();
    else if (result === 'not-enough') haptics.notify('warning');
    else if (result === 'failed') haptics.notify('error');
  };

  // A second tap while the first save runs gets no haptic: it writes nothing.
  const submit = async () => {
    if (form.isSaving()) return;
    haptics.impact('light');
    onResult(await form.submit());
  };

  const payAnyway = async () => {
    if (form.isSaving()) return;
    haptics.notify('warning');
    onResult(await form.payAnyway());
  };

  const notEnough = form.phase.name === 'not-enough' ? form.phase : null;

  return (
    <View testID="add-expense-screen" style={[styles.fill, { backgroundColor: colors.sheet }]}>
      <StickyHeader scrolled={scroll.scrolled} surface="sheet" safeTop={false} style={[column, { paddingTop: 20, paddingBottom: spacing.cardGap }]}>
        <View style={styles.titleRow}>
          <AppText variant="screenTitle" accessibilityRole="header" style={[styles.grow, { color: colors.text }]}>
            Add expense
          </AppText>
          <IconButton icon={CloseIcon} accessibilityLabel="Close" surface="card" compact onPress={close} />
        </View>
      </StickyHeader>
      <ScrollView {...scroll.scrollProps} keyboardShouldPersistTaps="handled" contentContainerStyle={[column, { paddingTop: 20 - spacing.cardGap, paddingBottom: insets.bottom + spacing.sectionGap, gap: 20 }]}>
        {form.wallets.status === 'loading' ? <LoadingState rows={2} bare /> : null}
        {form.wallets.status === 'error' ? <ErrorState bare title="Couldn't load your wallets" line="Your data is still on this phone." onRetry={form.wallets.retry} /> : null}
        {form.wallets.status === 'ready' ? (
          <>
            <AmountInput accessibilityLabel="Amount" text={form.amountText} onChangeText={form.setAmountText} error={form.amountError ?? undefined} autoFocus testID="expense-amount" />
            <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Wallet">
              {form.chips.map((chip) => (
                <WalletChip
                  key={chip.id}
                  emoji={chip.emoji}
                  name={chip.name}
                  accent={chip.accent}
                  surface="card"
                  selected={form.walletId === chip.id}
                  onPress={() => {
                    if (form.walletId !== chip.id) haptics.selection();
                    form.selectWallet(chip.id);
                  }}
                  testID={`expense-wallet-${chip.name}`}
                />
              ))}
            </View>
            <TextPillInput value={form.note} onChangeText={form.setNote} placeholder="Add a note" accessibilityLabel="Note" maxLength={100} testID="expense-note" />
            <FilterChip
              label={form.dayLabel}
              surface="card"
              accessibilityLabel={`Date, ${form.dayLabel}`}
              onPress={() => {
                haptics.impact('light');
                setDayPicker(true);
              }}
              testID="expense-day"
            />
            {form.error ? (
              <AppText variant="label" accessibilityRole="alert" style={{ color: colors.dangerInk }}>
                {form.error}
              </AppText>
            ) : null}
            <PrimaryPill label="Add expense" onPress={submit} disabled={form.saving || !form.walletId} testID="expense-submit" />
          </>
        ) : null}
      </ScrollView>

      <Sheet isPresented={dayPicker} onDismiss={() => setDayPicker(false)} title="Spent on" subtitle="Any day this month, up to today.">
        <View style={styles.chips}>
          {form.days.map((d) => (
            <WalletChip
              key={d.key}
              name={d.label}
              surface="card"
              selected={form.day === d.key}
              onPress={() => {
                haptics.selection();
                form.setDay(d.key);
                setDayPicker(false);
              }}
            />
          ))}
        </View>
      </Sheet>

      <Sheet isPresented={notEnough !== null} onDismiss={form.backToEditing} testID="not-enough-sheet">
        <View style={styles.notEnough}>
          <View style={[styles.warnCircle, { backgroundColor: tint(colors.warning, WARNING_TINT) }]}>
            <AlertIcon color={colors.warningInk} size={26} />
          </View>
          <AppText variant="screenTitle" accessibilityRole="header" style={[styles.centre, { color: colors.text }]}>
            {notEnough?.title}
          </AppText>
          <AppText variant="body" style={[styles.centre, { color: colors.textMuted }]}>
            {notEnough?.line}
          </AppText>
        </View>
        {form.error ? (
          <AppText variant="label" accessibilityRole="alert" style={[styles.centre, { color: colors.dangerInk }]}>
            {form.error}
          </AppText>
        ) : null}
        <PrimaryPill label="Pay anyway" onPress={payAnyway} disabled={form.saving} testID="expense-pay-anyway" />
        <View style={styles.centreBox}>
          <TextLink label="Cancel" onPress={form.backToEditing} />
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  notEnough: { alignItems: 'center', gap: 6 },
  warnCircle: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  centre: { textAlign: 'center' },
  centreBox: { alignItems: 'center' },
});
