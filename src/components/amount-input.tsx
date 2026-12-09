// Amount input from the design system ("Inputs"): large display digits with a ₹ prefix.
// Editing shows a blinking caret. Empty shows a muted "₹0", or just "₹" and the caret while
// focused. Error adds a danger-ink line, and locked (amount set by the shop's QR) shows a lock
// circle and a note. A transparent TextInput on top takes the typing and focus, so the system
// keyboard and paste still work. The digits stay on one line and shrink to fit, down to 70%.
import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import Animated, { cancelAnimation, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { DISPLAY_MIN_SCALE } from '@/components/amount-text';
import { AppText } from '@/components/app-text';
import { typedAmountLabel, displayINR } from '@/components/format';
import { LockIcon } from '@/components/icons';
import type { Paise } from '@/types/ledger';
import { useTheme } from '@/theme';

type EditingProps = {
  locked?: false;
  /** Raw typed rupees, such as "200" or "200.5". The screen parses it with `parseAmountInput`. */
  text: string;
  onChangeText: (text: string) => void;
  /** Shown under the digits in danger ink, such as "Enter an amount". */
  error?: string;
  autoFocus?: boolean;
};

type LockedProps = {
  locked: true;
  amount: Paise;
  /** Note under the digits, such as "Amount set by the shop". */
  note: string;
};

type Props = (EditingProps | LockedProps) & {
  accessibilityLabel: string;
  testID?: string;
};

const CARET_BLINK_MS = 500;
const RUPEE = '₹';
const LOCK_CIRCLE = 32;

export function AmountInput(props: Props) {
  const { colors } = useTheme();

  if (props.locked) {
    return (
      <View testID={props.testID} accessible accessibilityLabel={`${props.accessibilityLabel}, ${displayINR(props.amount)}, ${props.note}`}>
        <View style={styles.row}>
          <AppText variant="display" style={[styles.digits, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={DISPLAY_MIN_SCALE}>
            {displayINR(props.amount)}
          </AppText>
          <View style={[styles.lock, { backgroundColor: colors.cardAlt }]}>
            <LockIcon color={colors.textMuted} size={16} />
          </View>
        </View>
        <AppText variant="label" style={{ color: colors.textMuted }}>
          {props.note}
        </AppText>
      </View>
    );
  }

  return <EditableAmount {...props} />;
}

function EditableAmount({ text, onChangeText, error, autoFocus, accessibilityLabel, testID }: EditingProps & { accessibilityLabel: string; testID?: string }) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const empty = text === '';

  return (
    <View>
      <View style={styles.row}>
        {/* Empty and focused shows "₹" then the caret, so the first digit lands where the caret is. */}
        <AppText
          variant="display"
          style={[styles.digits, { color: empty ? colors.textMuted : colors.text }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={DISPLAY_MIN_SCALE}
        >
          {empty && focused ? RUPEE : typedAmountLabel(text)}
        </AppText>
        {focused ? <Caret /> : null}
        <TextInput
          value={text}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus={autoFocus}
          keyboardType="decimal-pad"
          inputMode="decimal"
          caretHidden
          maxLength={12}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={error}
          testID={testID}
          style={[StyleSheet.absoluteFill, styles.input]}
        />
      </View>
      {error ? (
        <AppText variant="label" style={{ color: colors.dangerInk }}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

/** A 2 by 36 bar that blinks once a second. With Reduce Motion it stays on. */
function Caret() {
  const { colors, reduceMotion } = useTheme();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      opacity.set(1);
      return;
    }
    const instant = { duration: 0, reduceMotion: ReduceMotion.Never };
    opacity.set(withRepeat(withSequence(withDelay(CARET_BLINK_MS, withTiming(0, instant)), withDelay(CARET_BLINK_MS, withTiming(1, instant))), -1));
    return () => cancelAnimation(opacity);
  }, [opacity, reduceMotion]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return <Animated.View style={[styles.caret, { backgroundColor: colors.text }, style]} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  // Lets the digits shrink inside the row instead of pushing the caret or lock off screen.
  digits: { flexShrink: 1 },
  lock: { width: LOCK_CIRCLE, height: LOCK_CIRCLE, borderRadius: LOCK_CIRCLE / 2, alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  caret: { width: 2, height: 36, borderRadius: 2, marginLeft: 4 },
  // Transparent text and no outline: the display digits above are what the person sees.
  input: { opacity: 0, outlineStyle: 'solid', outlineWidth: 0 },
});
