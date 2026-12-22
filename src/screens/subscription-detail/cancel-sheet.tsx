// "I cancelled it" for a UPI AutoPay plan (design `subs-cancel`): the plan with the merchant and the
// AutoPay in the UPI app are two separate things to stop. Done saves what is ticked; a step left
// open stays on the subscription's screen.
import { type ReactNode, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { PrimaryPill } from '@/components/button';
import { WalletChip } from '@/components/chips';
import { CheckIcon } from '@/components/icons';
import { usePressScale } from '@/components/press-scale';
import { Sheet, SheetScroll, useOpenings } from '@/components/sheet';
import { useHaptics } from '@/hooks/use-haptics';
import { fontFamily, motion, radii, tint, useTheme } from '@/theme';
import type { CancelChecks } from '@/types/subscriptions';

import { useNameLines } from '../subscriptions/countdown';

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
    <Sheet isPresented={isPresented} onDismiss={onDismiss} large testID="cancel-sheet">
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
        <View>
          <AppText variant="sheetTitle" accessibilityRole="header" style={{ color: colors.text }}>
            {`Stop ${name} in two steps`}
          </AppText>
          <View accessible accessibilityLabel={`${done} of 2 done`} accessibilityLiveRegion="polite" style={styles.progress}>
            {[1, 2].map((n) => (
              <Animated.View key={n} style={[styles.bar, FADE, { backgroundColor: done >= n ? colors.success : colors.hairline }]} />
            ))}
            <AppText variant="subsDetailStrong" style={{ color: colors.textMuted }}>
              {`${done} of 2`}
            </AppText>
          </View>
        </View>
        <Step number={1} title={`Cancel the plan with ${name}`} why="Ends the plan" checked={checks.merchant} onToggle={toggle('merchant')} testID="step-merchant" />
        <Step
          number={2}
          title={`Revoke the AutoPay in ${appName}`}
          why="Stops the debits"
          checked={checks.autopay}
          onToggle={toggle('autopay')}
          action={onOpenApp && !checks.autopay ? <WalletChip large name={`Open ${appName}`} idleColor={colors.sheet} selected={false} onPress={onOpenApp} testID="cancel-open-app" /> : null}
          testID="step-autopay"
        />
        <AppText variant="subsDetail" accessibilityLiveRegion="polite" style={[styles.note, { color: done === 2 ? colors.successInk : colors.textMuted }]}>
          {done === 2 ? 'Both done. bapp stops every reminder.' : `A step left open shows on ${name} as "AutoPay still open".`}
        </AppText>
      </SheetScroll>
      {error ? (
        <AppText variant="subsDetail" accessibilityRole="alert" style={{ color: colors.dangerInk }} testID="cancel-error">
          {error}
        </AppText>
      ) : null}
      <PrimaryPill large label="Done" disabled={busy} onPress={() => onDone(checks)} testID="cancel-done" />
    </>
  );
}

type StepProps = { number: number; title: string; why: string; checked: boolean; onToggle: () => void; /** A button of its own, beside the part that ticks the step. */ action?: ReactNode; testID: string };

function Step({ number, title, why, checked, onToggle, action, testID }: StepProps) {
  const { colors } = useTheme();
  const { pressed, animatedStyle } = usePressScale();
  const lines = useNameLines();
  return (
    <Animated.View style={animatedStyle}>
      <Animated.View style={[styles.step, FADE, lines > 1 && styles.wrap, { backgroundColor: checked ? tint(colors.success, 0.16) : colors.cardAlt }]}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${title}. ${why}`}
          aria-checked={checked}
          onPress={onToggle}
          onPressIn={() => pressed.set(1)}
          onPressOut={() => pressed.set(0)}
          testID={testID}
          style={[styles.tick, lines > 1 && styles.tickWide]}
        >
          <View style={[styles.number, checked ? { backgroundColor: colors.success } : [styles.todo, { backgroundColor: colors.sheet, borderColor: colors.dash }]]}>
            {checked ? (
              <Animated.View entering={ZoomIn.duration(motion.duration.standard).easing(motion.easing.standard)}>
                <CheckIcon color={colors.onDanger} size={18} />
              </Animated.View>
            ) : (
              <AppText variant="cardTitle" maxFontSizeMultiplier={1} style={[styles.digit, { color: colors.text }]}>
                {String(number)}
              </AppText>
            )}
          </View>
          <View style={styles.grow}>
            <AppText variant="subsTextStrong" style={{ color: colors.text }}>
              {title}
            </AppText>
            <AppText variant="subsDetail" style={{ color: colors.textMuted }}>
              {why}
            </AppText>
          </View>
        </Pressable>
        {action ? <View style={styles.action}>{action}</View> : null}
      </Animated.View>
    </Animated.View>
  );
}

/** A colour that changes with a tick eases over 240 ms. */
const FADE = { transitionProperty: 'backgroundColor', transitionDuration: motion.duration.standard } as const;

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  bar: { flex: 1, height: 6, borderRadius: 3 },
  step: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 12, paddingRight: 14, borderRadius: radii.card },
  // At a large font the button goes under the words, not beside them.
  wrap: { flexWrap: 'wrap', paddingBottom: 12 },
  tick: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  action: { alignSelf: 'center' },
  tickWide: { flexBasis: '100%' },
  number: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  digit: { fontFamily: fontFamily.semiBold },
  todo: { borderWidth: 1.5 },
  note: { paddingHorizontal: 4 },
});
