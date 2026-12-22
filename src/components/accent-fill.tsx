// The soft two-stop fill behind a subscription's countdown and a service tile (design/README.md,
// "Subscriptions"): one colour from strong at the top left to faint at the bottom right, over the
// surface below it. Render it first inside a box with `overflow: 'hidden'`.
import { useId, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

type Props = {
  color: string;
  /** Opacity at the top left and at the bottom right. */
  from: number;
  to: number;
};

/** The design's `linear-gradient(155deg, ...)`: down, and a little to the right. */
const ANGLE = (155 * Math.PI) / 180;
const DIRECTION = { x: Math.sin(ANGLE), y: -Math.cos(ANGLE) };

export function AccentFill({ color, from, to }: Props) {
  const [box, setBox] = useState({ width: 1, height: 1 });
  // Each gradient needs its own id: on web every inline SVG shares one id space.
  const id = `accent${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  // As CSS lays it out: through the middle, and long enough that the corners take the end colours.
  const reach = (box.width * DIRECTION.x + box.height * DIRECTION.y) / 2;
  const at = (side: 1 | -1) => ({ x: box.width / 2 + side * reach * DIRECTION.x, y: box.height / 2 + side * reach * DIRECTION.y });
  const [start, end] = [at(-1), at(1)];
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={({ nativeEvent: { layout } }) => setBox({ width: layout.width, height: layout.height })}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={start.x} y1={start.y} x2={end.x} y2={end.y}>
            <Stop offset="0" stopColor={color} stopOpacity={from} />
            <Stop offset="1" stopColor={color} stopOpacity={to} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
