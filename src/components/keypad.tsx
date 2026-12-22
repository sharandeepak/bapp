// In-app amount keypad: 1 to 9, point, 0 and delete in a 3-column grid. It replaces the system
// keyboard on Pay, which would cover the wallets and the Pay button.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { DeleteIcon } from '@/components/icons';
import { usePressScale } from '@/components/press-scale';
import type { KeypadKey } from '@/lib/keypad';
import { motion, useTheme } from '@/theme';

const ROWS: readonly (readonly KeypadKey[])[] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', 'delete'],
];

const SPOKEN: Partial<Record<KeypadKey, string>> = { '.': 'Decimal point', delete: 'Delete' };

/** Half of it is each key's hit slop, so a tap between two keys still lands on one. */
const KEY_GAP = 4;

type Props = {
  onKey: (key: KeypadKey) => void;
  /** From `keypadLayoutFor`: 44 to 56. */
  keyHeight: number;
  testID?: string;
};

export function Keypad({ onKey, keyHeight, testID }: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.grid} testID={testID}>
      {ROWS.map((row) => (
        <View key={row[0]} style={styles.row}>
          {row.map((key) => (
            <Key key={key} label={SPOKEN[key] ?? key} minHeight={keyHeight} onPress={() => onKey(key)} testID={`key-${key}`}>
              {key === 'delete' ? (
                <DeleteIcon color={colors.text} size={24} />
              ) : (
                <AppText variant="greeting" style={{ color: colors.text }}>
                  {key}
                </AppText>
              )}
            </Key>
          ))}
        </View>
      ))}
    </View>
  );
}

type KeyProps = { label: string; minHeight: number; onPress: () => void; testID: string; children: ReactNode };

/** A bare digit barely shows the press scale, so a held key also fills with the card colour. */
function Key({ label, minHeight, onPress, testID, children }: KeyProps) {
  const { colors, radii, reduceMotion } = useTheme();
  const { pressed, animatedStyle } = usePressScale();
  const fill = useAnimatedStyle(() => ({ opacity: withTiming(pressed.get(), reduceMotion ? motion.reducedFade : motion.press) }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onPressIn={() => pressed.set(1)}
      onPressOut={() => pressed.set(0)}
      hitSlop={KEY_GAP / 2}
      testID={testID}
      style={styles.cell}
    >
      <Animated.View style={[styles.key, { minHeight }, animatedStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: radii.tile, backgroundColor: colors.card }, fill]} />
        {children}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { gap: KEY_GAP },
  row: { flexDirection: 'row', gap: KEY_GAP },
  cell: { flex: 1 },
  key: { alignItems: 'center', justifyContent: 'center' },
});
