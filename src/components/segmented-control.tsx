// Segmented control from the design system: 52 high, 4 inner padding, 2 or 3 options. The
// ink pill slides to the selected option on the snappy spring; with Reduce Motion it fades in.
// Custom-built: the universal @expo/ui layer has no segmented control (Picker is a menu or
// wheel), and its platform segmented pickers have no web version or ink pill.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import type { Surface } from '@/components/button';
import { motion, useTheme } from '@/theme';

const REDUCED_ENTER = FadeIn.duration(motion.duration.reducedFade).reduceMotion(ReduceMotion.Never);

export type SegmentOption<T extends string> = { value: T; label: string };

type Props<T extends string> = {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Card on canvas (default), cardAlt inside a card or sheet. */
  surface?: Surface;
  accessibilityLabel: string;
  disabled?: boolean;
  testID?: string;
};

export function SegmentedControl<T extends string>({ options, value, onChange, surface = 'canvas', accessibilityLabel, disabled, testID }: Props<T>) {
  const { colors, type, size, radii, reduceMotion } = useTheme();
  const [width, setWidth] = useState(0);
  const pad = size.segmentedPadding;
  const segment = width > 0 ? (width - pad * 2) / options.length : 0;
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  const x = useSharedValue(0);
  const laidOutSegment = useSharedValue(0);

  useEffect(() => {
    // The first layout (and any resize) places the pill without a slide; only a new
    // selection springs. Otherwise a control opening on its 2nd option slides in from the left.
    const resized = laidOutSegment.get() !== segment;
    laidOutSegment.set(segment);
    const target = index * segment;
    x.set(reduceMotion || resized ? target : withSpring(target, motion.spring.snappy));
  }, [index, segment, reduceMotion, x, laidOutSegment]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
    opacity: segment > 0 ? 1 : 0,
  }));

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[
        styles.root,
        {
          height: size.segmented,
          padding: pad,
          borderRadius: radii.pill,
          backgroundColor: surface === 'canvas' ? colors.card : colors.cardAlt,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Animated.View
        // Reduce Motion: a new pill fades in at the selected option instead of sliding.
        key={reduceMotion ? `pill-${index}` : 'pill'}
        entering={reduceMotion ? REDUCED_ENTER : undefined}
        style={[styles.pill, { top: pad, bottom: pad, left: pad, width: segment, borderRadius: radii.pill, backgroundColor: colors.ink }, pillStyle]}
      />
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            aria-selected={selected}
            aria-disabled={!!disabled}
            disabled={disabled}
            onPress={() => {
              if (!selected) onChange(option.value);
            }}
            style={styles.option}
          >
            <Text style={[type.secondaryPill, { lineHeight: 22, color: selected ? colors.onInk : colors.text }]} numberOfLines={1}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexDirection: 'row' },
  pill: { position: 'absolute' },
  option: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
});
