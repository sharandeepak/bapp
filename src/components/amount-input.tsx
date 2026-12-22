// Amount input from the design system ("Inputs"): large display digits with a ₹ prefix.
// Editing shows a blinking caret. Empty shows a muted "₹0", or just "₹" and the caret while
// focused. Error adds a danger-ink line. A transparent TextInput on top takes the typing and focus, so the system
// keyboard and paste still work. The digits stay on one line and shrink to fit, down to 70%.
import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import Animated, { cancelAnimation, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { DISPLAY_MIN_SCALE } from '@/components/amount-text';
import { AppText } from '@/components/app-text';
import { typedAmountLabel } from '@/components/format';
import { useTheme } from '@/theme';

type Props = {
  /** Raw typed rupees, such as "200" or "200.5". The screen parses it with `parseAmountInput`. */
  text: string;
  onChangeText: (text: string) => void;
  /** Shown under the digits in danger ink, such as "Enter an amount". */
  error?: string;
  autoFocus?: boolean;
  /** Large and centred, for a price that leads a form. */
  centred?: boolean;
  accessibilityLabel: string;
  testID?: string;
};

const CARET_BLINK_MS = 500;
const RUPEE = '₹';

export function AmountInput({ text, onChangeText, error, autoFocus, centred, accessibilityLabel, testID }: Props) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const empty = text === '';

  return (
    <View>
      <View style={[styles.row, centred && styles.centred]}>
        {/* Empty and focused shows "₹" then the caret, so the first digit lands where the caret is. */}
        <AppText
          variant={centred ? 'priceEntry' : 'display'}
          style={[styles.digits, { color: empty ? colors.textMuted : colors.text }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={DISPLAY_MIN_SCALE}
        >
          {empty && focused ? RUPEE : typedAmountLabel(text)}
        </AppText>
        {focused ? <Caret height={centred ? 48 : undefined} /> : null}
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
        <AppText variant="label" style={[centred && styles.centredText, { color: colors.dangerInk }]}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

/** A bar 2 wide that blinks once a second. With Reduce Motion it stays on. */
export function Caret({ height = 36 }: { height?: number }) {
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
  return <Animated.View style={[styles.caret, { height, backgroundColor: colors.text }, style]} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  centred: { justifyContent: 'center', minHeight: 60 },
  centredText: { textAlign: 'center' },
  // Lets the digits shrink inside the row instead of pushing the caret off screen.
  digits: { flexShrink: 1 },
  caret: { width: 2, borderRadius: 2, marginLeft: 4 },
  // Transparent text and no outline: the display digits above are what the person sees.
  input: { opacity: 0, outlineStyle: 'solid', outlineWidth: 0 },
});
