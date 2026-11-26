// Progress bar: 8 high, rounded track. The fill eases to its new length over the emphasis
// duration (360 ms). It moves with translateX inside a clipped track, so only a transform
// animates and the rounded end keeps its shape. With Reduce Motion the fill jumps.
import { useEffect, useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { motion, useTheme } from '@/theme';

type Props = {
  /** 0 to 1. Values outside are clamped. */
  progress: number;
  fillColor: string;
  trackColor: string;
  /** Screen reader text, such as "₹360 of ₹1,000 spent". */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

export function ProgressBar({ progress, fillColor, trackColor, accessibilityLabel, style }: Props) {
  const { size, radii, reduceMotion } = useTheme();
  const [width, setWidth] = useState(0);
  const clamped = Math.max(0, Math.min(1, progress));
  const offset = -(1 - clamped) * width;

  const x = useSharedValue<number | null>(null);

  useEffect(() => {
    if (width === 0) return;
    // Reduce Motion: the fill jumps to its length, as count-ups do (SPEC.md section 9).
    if (reduceMotion) {
      x.set(offset);
      return;
    }
    // The first measure starts the fill empty, so a new bar fills up to its value.
    if (x.get() === null) x.set(-width);
    x.set(withTiming(offset, { duration: motion.duration.emphasis, easing: motion.easing.standard }));
  }, [offset, width, reduceMotion, x]);

  const fillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() ?? -10000 }] }));

  return (
    <View
      accessible={accessibilityLabel !== undefined}
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      // aria-* props, not accessibilityValue: react-native-web only maps the aria form.
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.track, { height: size.progressBar, borderRadius: radii.pill, backgroundColor: trackColor }, style]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: radii.pill, backgroundColor: width > 0 ? fillColor : 'transparent' }, fillStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { overflow: 'hidden' },
});
