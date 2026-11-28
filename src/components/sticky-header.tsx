// A header that stays put above a scrolling screen. It paints the status-bar area and its own
// row in the screen's background, so content scrolls under it instead of under the clock, and
// fades in a hairline once the content below has scrolled.
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { motion, useTheme } from '@/theme';

type Props = {
  children?: ReactNode;
  /** True once the content below has scrolled. Shows the hairline. */
  scrolled: boolean;
  /** Screen background. Defaults to `canvas`; sheets pass `sheet`. */
  surface?: 'canvas' | 'sheet';
  /** Adds the status-bar height above the row. False for sheets, which start below it. */
  safeTop?: boolean;
  /** Padding and layout of the row below the status-bar area. */
  style?: StyleProp<ViewStyle>;
};

export function StickyHeader({ children, scrolled, surface = 'canvas', safeTop = true, style }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // The hairline is already the reduced form of motion: a short fade, kept under Reduce Motion.
  const shown = useSharedValue(scrolled ? 1 : 0);
  useEffect(() => {
    shown.set(withTiming(scrolled ? 1 : 0, motion.reducedFade));
  }, [scrolled, shown]);
  const hairline = useAnimatedStyle(() => ({ opacity: shown.get() }));

  return (
    <View style={[styles.bar, { paddingTop: safeTop ? insets.top : 0, backgroundColor: colors[surface] }]}>
      <View style={style}>{children}</View>
      <Animated.View pointerEvents="none" style={[styles.hairline, { backgroundColor: colors.hairline }, hairline]} />
    </View>
  );
}

/** Scroll offset past which the header shows its hairline. */
const SCROLLED_AT = 2;

/**
 * View state for `StickyHeader`. Spread `scrollProps` on the ScrollView or FlatList below it.
 * State changes only when the offset crosses SCROLLED_AT, so scrolling does not re-render.
 */
export function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > SCROLLED_AT;
    if (next !== scrolled) setScrolled(next);
  };
  return { scrolled, scrollProps: { onScroll, scrollEventThrottle: 16 } };
}

const styles = StyleSheet.create({
  bar: { zIndex: 1 },
  hairline: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
});
