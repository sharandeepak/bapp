// Layout shared by the onboarding steps: words over a field of bubbles, and the pinned button.
import { type ReactNode, useEffect } from 'react';
import { type StyleProp, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import type { FieldBubble } from '@/components/bubble-field';
import type { BubbleView } from '@/hooks/use-onboarding';
import { motion, type ThemeColors, useContentColumn, useLayout, useTheme } from '@/theme';

const RISE = 12;
/** Under this much height at text size 1, the words take a smaller style so the bubbles keep their room. */
const SHORT = 520;
const MAX_FONT_SCALE = 1.3;

/** A low window, or large text in a normal one. */
export function useIsShort(): boolean {
  const { height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return (height - insets.top - insets.bottom) / Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE) < SHORT;
}

/** The widest a rolling number gets. */
export function useNumberWidth(): number {
  const { windowWidth, columnInset } = useLayout();
  return windowWidth - 2 * columnInset;
}

/** The column's full width, side margins included: how far the bubbles spread. */
export function useFieldWidth(): ViewStyle {
  const { contentMaxWidth, gutter } = useLayout();
  return { width: '100%', maxWidth: contentMaxWidth === null ? undefined : contentMaxWidth + 2 * gutter, alignSelf: 'center' };
}

/** Words and buttons rise in as a step opens. Reduce Motion fades them. */
export function Rise({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const { reduceMotion } = useTheme();
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.set(reduceMotion ? withTiming(1, { duration: motion.duration.reducedFade, reduceMotion: ReduceMotion.Never }) : withDelay(delay, withTiming(1, { duration: motion.duration.emphasis, easing: motion.easing.standard })));
  }, [shown, delay, reduceMotion]);
  const rise = useAnimatedStyle(() => ({ opacity: shown.get(), transform: [{ translateY: reduceMotion ? 0 : (1 - shown.get()) * RISE }] }));
  return <Animated.View style={[style, rise]}>{children}</Animated.View>;
}

type StageProps = {
  /** Over the bubbles. It takes no touches, so a bubble thrown up behind it can be caught. */
  words?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  testID: string;
};

export function Stage({ words, children, footer, testID }: StageProps) {
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.fill} testID={testID}>
      {words ? (
        <View pointerEvents="none" style={[styles.words, column]}>
          {words}
        </View>
      ) : null}
      <View style={styles.fill}>{children}</View>
      {footer ? <View style={[styles.footer, column, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>{footer}</View> : null}
    </View>
  );
}

export function StepTitle({ children, centre }: { children: string; centre?: boolean }) {
  const { colors } = useTheme();
  const isShort = useIsShort();
  return (
    <Rise>
      <AppText variant={isShort ? 'prompt' : 'display'} accessibilityRole="header" style={[centre && styles.centre, { color: colors.text }]}>
        {children}
      </AppText>
    </Rise>
  );
}

/** A bubble in its category's colour. Shops bapp does not know and "Everything else" are plain. */
export function fieldBubble(b: Pick<BubbleView, 'key' | 'label' | 'icon' | 'colorKey' | 'amountLabel'>, colors: ThemeColors, action = ''): FieldBubble {
  return {
    id: b.key,
    label: b.label,
    icon: b.icon,
    amount: b.amountLabel,
    fill: b.colorKey ? colors.wallet[b.colorKey] : colors.card,
    ink: b.colorKey ? colors.onWalletSmall : colors.text,
    accessibilityLabel: `${b.label}, ${b.amountLabel}${action}`,
  };
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // The bubbles fall behind the words and the button.
  words: { zIndex: 1, paddingTop: 16, gap: 6 },
  footer: { zIndex: 1, paddingTop: 10, gap: 6 },
  centre: { textAlign: 'center' },
});
