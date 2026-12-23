// Settings > Savings goal (SPEC.md section 8): what it is for, what it costs and how much is set free
// each month. The sheet sits at the end of the screen, so its scrim covers all of it.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AmountInput } from '@/components/amount-input';
import { AppText } from '@/components/app-text';
import { PrimaryPill, TextLink } from '@/components/button';
import { Sheet, SheetScroll, useOpenings } from '@/components/sheet';
import { TextPillInput } from '@/components/text-pill-input';
import { type GoalEdit, useSavingsGoal } from '@/hooks/use-savings-goal';
import { useTheme } from '@/theme';

import { FlagIcon } from './icons';
import { Row, Section } from './rows';

type Goal = ReturnType<typeof useSavingsGoal>;

export function SavingsGoalSection({ goal, onOpen }: { goal: Goal; onOpen: () => void }) {
  const { colors } = useTheme();
  const { state, retry } = goal;
  const status =
    state.status === 'ready' ? { text: state.data.summary, color: colors.textMuted } : state.status === 'error' ? { text: "Couldn't load it. Tap to try again.", color: colors.dangerInk } : { text: 'Loading…', color: colors.textMuted };
  return (
    <Section title="Savings">
      <Row icon={FlagIcon} label="Savings goal" status={status} onPress={state.status === 'error' ? retry : state.status === 'ready' ? onOpen : undefined} divider={false} testID="savings-goal-row" />
    </Section>
  );
}

export function SavingsGoalSheet({ goal, isPresented, onClose }: { goal: Goal; isPresented: boolean; onClose: () => void }) {
  const openings = useOpenings(isPresented);
  if (goal.state.status !== 'ready') return null;
  const close = () => {
    goal.reset();
    onClose();
  };
  return (
    <Sheet isPresented={isPresented} onDismiss={close} title="Savings goal" subtitle="What you are saving for, and how much you set free for it each month." testID="savings-goal-sheet">
      <GoalForm key={openings} goal={goal} start={goal.state.data.form} canRemove={goal.state.data.isSet} onDone={close} />
    </Sheet>
  );
}

function GoalForm({ goal, start, canRemove, onDone }: { goal: Goal; start: GoalEdit; canRemove: boolean; onDone: () => void }) {
  const { colors } = useTheme();
  const [form, setForm] = useState(start);
  const set = (part: Partial<GoalEdit>) => setForm({ ...form, ...part });
  const busy = goal.writeState.status === 'running';
  const done = (ok: boolean | undefined) => ok && onDone();
  const label = (text: string) => (
    <AppText variant="label" style={{ color: colors.textDetail }}>
      {text}
    </AppText>
  );

  return (
    <>
      <SheetScroll>
        <View style={styles.field}>
          {label('Saving for')}
          <TextPillInput value={form.name} onChangeText={(name) => set({ name })} placeholder="e.g. Goa" accessibilityLabel="Saving for" maxLength={40} testID="goal-name" />
        </View>
        <View style={styles.field}>
          {label('It costs')}
          <AmountInput text={form.priceText} onChangeText={(priceText) => set({ priceText })} accessibilityLabel="What it costs, in rupees" testID="goal-cost" />
        </View>
        <View style={styles.field}>
          {label('Set free each month')}
          <AmountInput text={form.monthlyText} onChangeText={(monthlyText) => set({ monthlyText })} accessibilityLabel="Set free each month, in rupees" testID="goal-monthly" />
        </View>
      </SheetScroll>
      {goal.writeState.status === 'error' ? (
        <AppText variant="body" accessibilityRole="alert" style={{ color: colors.dangerInk }} testID="goal-error">
          {goal.writeState.error.message}
        </AppText>
      ) : null}
      <PrimaryPill large label="Save" onPress={() => void goal.save(form).then(done)} disabled={busy} testID="goal-save" />
      {canRemove ? (
        <View style={styles.remove}>
          <TextLink label="Remove goal" destructive disabled={busy} onPress={() => void goal.remove().then(done)} testID="goal-remove" />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  remove: { alignItems: 'center' },
});
