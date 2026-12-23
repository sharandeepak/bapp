// A big amount whose digits roll to their new value, like an odometer. Each digit is a strip of 0 to 9
// behind a one-line window, moved with translateY only. With Reduce Motion the new value just shows.
import { useEffect, useRef, useState } from 'react';
import { type StyleProp, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { fontFamily, motion, useTheme } from '@/theme';

/** Poppins Medium widths, as shares of the text size: its digits are not all as wide. */
const WIDTHS: Record<string, number> = { '0': 0.651, '1': 0.36, '2': 0.587, '3': 0.604, '4': 0.657, '5': 0.649, '6': 0.652, '7': 0.57, '8': 0.648, '9': 0.645, ',': 0.235, '₹': 0.632, '.': 0.251 };
const OTHER_WIDTH = 0.6;
const LINE = 1.2;
const MAX_FONT_SCALE = 1.2;
/** Extra width on each side of a glyph, so rounding never wraps or cuts it. */
const SLACK = 4;
const DIGITS = '0123456789';
/** A held bubble changes its number nine times a second. A screen reader gets one of them each second, and the last. */
const SPEAK_EVERY_MS = 1000;

type Props = {
  /** "₹13,657". */
  value: string;
  /** Text size at font scale 1. It shrinks to fit `maxWidth`. */
  size: number;
  maxWidth: number;
  color: string;
  /** How long a roll takes. Longer for a reveal. */
  duration?: number;
  /** Reads each new value out, for a number that a control changes. */
  live?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

function useSpoken(value: string, live: boolean): string {
  const [spoken, setSpoken] = useState(value);
  const spokenAt = useRef(0);
  useEffect(() => {
    if (!live || spoken === value) return;
    const speak = () => {
      spokenAt.current = Date.now();
      setSpoken(value);
    };
    const timer = setTimeout(speak, Math.max(0, spokenAt.current + SPEAK_EVERY_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [live, spoken, value]);
  return live ? spoken : value;
}

export function RollingNumber({ value, size, maxWidth, color, duration = motion.duration.emphasis, live = false, style, testID }: Props) {
  const { fontScale } = useWindowDimensions();
  const spoken = useSpoken(value, live);
  const glyphs = [...value];
  const ems = glyphs.reduce((sum, g) => sum + (WIDTHS[g] ?? OTHER_WIDTH), 0);
  const fontSize = Math.min(size * Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE), maxWidth / Math.max(ems, 1));
  const line = Math.ceil(fontSize * LINE);

  return (
    <View accessible accessibilityRole="text" accessibilityLabel={spoken} accessibilityLiveRegion={live ? 'polite' : 'none'} style={[styles.row, { height: line }, style]} testID={testID}>
      {glyphs.map((glyph, i) => {
        const shape = { width: (WIDTHS[glyph] ?? OTHER_WIDTH) * fontSize, fontSize, line, color };
        return (
          // Keyed from the right, so the units digit stays the units digit when the number gets longer.
          <View key={glyphs.length - i} style={{ width: shape.width, height: line }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            {DIGITS.includes(glyph) ? <Digit digit={Number(glyph)} duration={duration} {...shape} /> : <Glyph text={glyph} {...shape} />}
          </View>
        );
      })}
    </View>
  );
}

type GlyphProps = { width: number; fontSize: number; line: number; color: string };

function Glyph({ text, width, fontSize, line, color }: GlyphProps & { text: string }) {
  return (
    // The size above already follows the system text size.
    <AppText variant="display" allowFontScaling={false} style={[styles.glyph, { width: width + 2 * SLACK, fontSize, lineHeight: line, height: line, color }]}>
      {text}
    </AppText>
  );
}

function Digit({ digit, duration, ...glyph }: GlyphProps & { digit: number; duration: number }) {
  const { reduceMotion } = useTheme();
  const { line } = glyph;
  const at = useSharedValue(reduceMotion ? digit : 0);

  useEffect(() => {
    at.set(reduceMotion ? digit : withTiming(digit, { duration, easing: motion.easing.standard }));
  }, [at, digit, duration, reduceMotion]);

  const strip = useAnimatedStyle(() => ({ transform: [{ translateY: -at.get() * line }] }));

  return (
    <View style={[styles.window, { height: line }]}>
      <Animated.View style={strip}>
        {[...DIGITS].map((d) => (
          <Glyph key={d} text={d} {...glyph} />
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center' },
  window: { overflow: 'hidden' },
  glyph: { fontFamily: fontFamily.medium, letterSpacing: 0, textAlign: 'center', marginLeft: -SLACK },
});
