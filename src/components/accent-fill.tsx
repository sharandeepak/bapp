// The soft two-stop fill behind a subscription's countdown and a service tile (design/README.md,
// "Subscriptions"): one colour from strong at the top left to faint at the bottom right, over the
// surface below it. Render it first inside a box with `overflow: 'hidden'`.
import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme';

type Props = {
  color: string;
  /** Opacity at the top left and at the bottom right. Dark mode stops at 0.4 (`DARK_LIMIT`). */
  from?: number;
  to?: number;
};

/** On the dark card, light text over a stronger lime, apricot or amber falls under 4.5:1. */
const DARK_LIMIT = 0.4;

export function AccentFill({ color, from = 0.5, to = 0.16 }: Props) {
  const { scheme } = useTheme();
  // Each gradient needs its own id: on web every inline SVG shares one id space.
  const id = `accent${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0.2" y1="0" x2="0.8" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={scheme === 'dark' ? Math.min(from, DARK_LIMIT) : from} />
            <Stop offset="1" stopColor={color} stopOpacity={to} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
