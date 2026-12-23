// The goal's picture in a circle, veiled from the top down to how much of it is paid for.
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { GoalPicture } from '@/components/goal-picture';
import type { GoalKind } from '@/types/goal';
import { motion, tint, useTheme } from '@/theme';

const VEIL = 0.8;

/** `share` is 0 to 1 and may move every frame. */
export function VeiledPicture({ kind, size, share }: { kind: GoalKind; size: number; share: SharedValue<number> }) {
  const { colors } = useTheme();
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: -size * share.get() }] }));
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]}>
      <GoalPicture kind={kind} />
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: tint(colors.canvas, VEIL) }, lift]} />
    </View>
  );
}

export function FillingPicture({ kind, size, share, label }: { kind: GoalKind; size: number; share: number; label: string }) {
  const { colors, reduceMotion } = useTheme();
  const at = useSharedValue(share);
  useEffect(() => {
    at.set(reduceMotion ? share : withTiming(share, { duration: motion.duration.standard, easing: motion.easing.standard }));
  }, [at, share, reduceMotion]);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={[styles.ring, { borderColor: colors.card, borderRadius: size / 2 }]}>
      <VeiledPicture kind={kind} size={size - 2 * RING} share={at} />
    </View>
  );
}

const RING = 5;
const styles = StyleSheet.create({
  circle: { overflow: 'hidden' },
  ring: { borderWidth: RING },
});
