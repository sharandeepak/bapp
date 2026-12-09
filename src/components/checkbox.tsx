// Checkbox from the design system: a 20 square with radius 6. Checked is ink with an onInk
// check that fades in over 120 ms; unchecked is a muted 1.5 border. The whole row,
// label included, is the 44 touch target.
// Custom-built: @expo/ui Checkbox renders the platform's own box, not this ink square.
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { CheckIcon } from '@/components/icons';
import { motion, useTheme } from '@/theme';

type Props = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Visible label beside the box. Without one, pass `accessibilityLabel`. */
  label?: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  /** 20 by default; UPI app rows use 22. */
  boxSize?: number;
  testID?: string;
};

// The check fades in; a zoom read as a jolt on every tap.
const CHECK_IN = FadeIn.duration(motion.duration.micro);

export function Checkbox({ checked, onChange, label, accessibilityLabel, disabled, boxSize = 20, testID }: Props) {
  const { colors, size, radii, reduceMotion } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel ?? label}
      aria-checked={checked}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      testID={testID}
      hitSlop={label ? 0 : (size.minTouch - boxSize) / 2}
      style={[styles.row, { minHeight: label ? size.minTouch : boxSize, opacity: disabled ? 0.4 : 1 }]}
    >
      <CheckboxBox checked={checked} boxSize={boxSize} animate={!reduceMotion} radius={boxSize > 20 ? radii.checkbox + 1 : radii.checkbox} />
      {label ? (
        <AppText variant="label" style={[styles.label, { color: colors.text }]}>
          {label}
        </AppText>
      ) : null}
    </Pressable>
  );
}

/** The box alone, for rows that own the press (UPI app rows). */
export function CheckboxBox({ checked, boxSize = 20, animate = true, radius = 6 }: { checked: boolean; boxSize?: number; animate?: boolean; radius?: number }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.box,
        {
          width: boxSize,
          height: boxSize,
          borderRadius: radius,
          backgroundColor: checked ? colors.ink : 'transparent',
          borderColor: checked ? colors.ink : colors.textMuted,
        },
      ]}
    >
      {checked ? (
        <Animated.View entering={animate ? CHECK_IN : undefined}>
          <CheckIcon color={colors.onInk} size={Math.round(boxSize * 0.65)} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' },
  box: { borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1 },
});
