// "I cancelled it" for a UPI AutoPay plan (design `subs-cancel`): the plan with the merchant and the
// AutoPay in the UPI app are two separate things to stop. Done saves what is ticked; a step left
// open stays on the subscription's screen.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PrimaryPill, SecondaryPill } from '@/components/button';
import { CheckIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { Sheet, SheetScroll, useOpenings } from '@/components/sheet';
import { useHaptics } from '@/hooks/use-haptics';
import { radii, tint, tintAlpha, useTheme } from '@/theme';
import type { CancelChecks } from '@/types/subscriptions';

type Props = {
  isPresented: boolean;
  name: string;
  appName: string;
  busy: boolean;
  /** What went wrong with Done or Open. It shows here, because the sheet covers the toast. */
  error: string | null;
  onDismiss: () => void;
  /** Null when no UPI app is set. */
  onOpenApp: (() => void) | null;
  onDone: (checks: CancelChecks) => void;
};

export function CancelSheet({ isPresented, onDismiss, ...rest }: Props) {
  const openings = useOpenings(isPresented);
  return (
    <Sheet isPresented={isPresented} onDismiss={onDismiss} title={`Stop ${rest.name} in two steps`} testID="cancel-sheet">
      <Steps key={openings} {...rest} />
    </Sheet>
  );
}

function Steps({ name, appName, busy, error, onOpenApp, onDone }: Omit<Props, 'isPresented' | 'onDismiss'>) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const [checks, setChecks] = useState<CancelChecks>({ merchant: false, autopay: false });
  const done = Number(checks.merchant) + Number(checks.autopay);
  const toggle = (step: keyof CancelChecks) => () => {
    haptics.selection();
    setChecks({ ...checks, [step]: !checks[step] });
  };

  return (
    <>
      <SheetScroll>
        <View accessible accessibilityLabel={`${done} of 2 done`} accessibilityLiveRegion="polite" style={styles.progress}>
          {[1, 2].map((n) => (
            <View key={n} style={[styles.bar, { backgroundColor: done >= n ? colors.success : colors.hairline }]} />
          ))}
          <AppText variant="secondaryPill" style={{ color: colors.textDetail }}>
            {`${done} of 2`}
          </AppText>
        </View>
        <Step number={1} title={`Cancel the plan with ${name}`} why="Ends the plan" checked={checks.merchant} onToggle={toggle('merchant')} testID="step-merchant" />
        <Step number={2} title={`Revoke the AutoPay in ${appName}`} why="Stops the debits" checked={checks.autopay} onToggle={toggle('autopay')} testID="step-autopay" />
        {onOpenApp && !checks.autopay ? <SecondaryPill surface="card" label={`Open ${appName}`} onPress={onOpenApp} testID="cancel-open-app" /> : null}
        <AppText variant="body" style={{ color: done === 2 ? colors.successInk : colors.textDetail }}>
          {done === 2 ? 'Both done. bapp stops every reminder.' : `Done stops the reminders. A step left open stays on ${name}'s screen.`}
        </AppText>
      </SheetScroll>
      {error ? (
        <AppText variant="body" accessibilityRole="alert" style={{ color: colors.dangerInk }} testID="cancel-error">
          {error}
        </AppText>
      ) : null}
      <PrimaryPill label="Done" disabled={busy} onPress={() => onDone(checks)} testID="cancel-done" />
    </>
  );
}

type StepProps = { number: number; title: string; why: string; checked: boolean; onToggle: () => void; testID: string };

function Step({ number, title, why, checked, onToggle, testID }: StepProps) {
  const { colors } = useTheme();
  return (
    <PressScale
      accessibilityRole="checkbox"
      accessibilityLabel={`${title}. ${why}`}
      aria-checked={checked}
      onPress={onToggle}
      testID={testID}
      style={[styles.step, { backgroundColor: checked ? tint(colors.success, tintAlpha.successTag) : colors.cardAlt }]}
    >
      <View style={[styles.number, checked ? { backgroundColor: colors.successInk } : [styles.todo, { backgroundColor: colors.sheet, borderColor: colors.dash }]]}>
        {checked ? (
          <CheckIcon color={colors.sheet} size={18} />
        ) : (
          <AppText variant="cardTitle" maxFontSizeMultiplier={1} style={{ color: colors.text }}>
            {String(number)}
          </AppText>
        )}
      </View>
      <View style={styles.grow}>
        <AppText variant="cardTitle" style={{ color: colors.text }}>
          {title}
        </AppText>
        <AppText variant="body" style={{ color: colors.textDetail }}>
          {why}
        </AppText>
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bar: { flex: 1, height: 6, borderRadius: 3 },
  step: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: radii.card },
  number: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  todo: { borderWidth: 1.5 },
});
