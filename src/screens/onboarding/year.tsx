// Step 4: the biggest bubble grows to twelve times its area, a year of the same spending.
import { useEffect, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { PrimaryPill } from '@/components/button';
import { useCrossfadeIn } from '@/components/card-parts';
import { RollingNumber } from '@/components/rolling-number';
import type { Onboarding } from '@/hooks/use-onboarding';
import { motion, useTheme } from '@/theme';

import { Rise, Stage } from './stage';
import { shared } from './styles';

const HOLD_MS = 1100;
const GROW_MS = 1200;
const NUMBER_SIZE = 72;
/** A year is twelve months of area, so √12 months of radius. */
const YEAR = Math.sqrt(12);
/** The grown bubble runs past both sides of a phone. */
const WIDTH_SHARE = 1.4;
/** The number stays clear of the bubble's edge and the window's. */
const NUMBER_SHARE = 0.8;
/** The month's words stay inside the small bubble at any text size. */
const MONTH_INSET = 6;

export function YearStep({ flow }: { flow: Onboarding }) {
  const { colors, reduceMotion } = useTheme();
  const fadeIn = useCrossfadeIn();
  const { year } = flow;
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [timeUp, setTimeUp] = useState(false);
  const grown = timeUp || reduceMotion;
  const size = Math.min(area.width * WIDTH_SHARE, area.height);
  const scale = useSharedValue(1 / YEAR);

  useEffect(() => {
    const timer = setTimeout(() => setTimeUp(true), HOLD_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (grown) scale.set(reduceMotion ? 1 : withTiming(1, { duration: GROW_MS, easing: motion.easing.standard }));
  }, [grown, reduceMotion, scale]);

  const grow = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => setArea({ width: layout.width, height: layout.height });
  if (!year) return null;
  const { bubble } = year;
  // A shop bapp does not know has the card's colour, which is dark in the dark theme.
  const ink = bubble.colorKey ? colors.onWalletSmall : colors.text;
  const month = { maxWidth: Math.max(0, size / YEAR - 2 * MONTH_INSET) };

  return (
    <Stage
      testID="onboarding-year-screen"
      footer={
        <View style={styles.footer}>
          {grown ? (
            <>
              <Rise delay={GROW_MS}>
                <AppText variant="body" style={[shared.centredText, { color: colors.text }]}>
                  Same bubble, twelve times over.
                </AppText>
              </Rise>
              <Rise delay={GROW_MS}>
                <PrimaryPill large label="What else could that be?" onPress={flow.next} testID="onboarding-next" />
              </Rise>
            </>
          ) : null}
        </View>
      }
    >
      <View style={styles.area} onLayout={measure}>
        <Animated.View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: bubble.colorKey ? colors.wallet[bubble.colorKey] : colors.card }, grow]} />
        {grown ? (
          <Animated.View entering={fadeIn} style={styles.text} accessibilityLiveRegion="polite">
            <AppText variant="formTitle" accessibilityRole="header" numberOfLines={2} style={[shared.centredText, { color: ink, maxWidth: area.width * NUMBER_SHARE }]}>
              {bubble.label}
            </AppText>
            <RollingNumber value={year.yearly} size={NUMBER_SIZE} maxWidth={Math.min(size, area.width) * NUMBER_SHARE} color={ink} duration={GROW_MS} testID="year-total" />
            <AppText variant="body" style={{ color: ink }} testID="year-sum">
              {year.sum}
            </AppText>
          </Animated.View>
        ) : (
          <View style={[styles.text, month]}>
            <AppText variant="label" numberOfLines={1} maxFontSizeMultiplier={1} style={{ color: ink }}>
              {bubble.label}
            </AppText>
            <AppText variant="formTitle" numberOfLines={1} maxFontSizeMultiplier={1} adjustsFontSizeToFit style={{ color: ink }}>
              {bubble.amountLabel}
            </AppText>
            <AppText variant="label" numberOfLines={1} maxFontSizeMultiplier={1} style={{ color: ink }}>
              in one month
            </AppText>
          </View>
        )}
      </View>
    </Stage>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  circle: { position: 'absolute' },
  text: { alignItems: 'center' },
  footer: { minHeight: 96, gap: 14, justifyContent: 'flex-end' },
});
