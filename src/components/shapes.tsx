// Card shapes from the design system ("Spacing, radii, depth"):
// - Notch: a 28 x 10 concave cut at the top centre of the 2nd and later stacked card or tile.
// - Cut-out corner: a canvas scoop (radius 34) at the bottom right of a card that holds a
//   pill, with two inverse corners (radius 20) where the scoop meets the card edges.
// Both are drawn in the canvas colour over the card, so the card behind must sit on canvas.
import type { ReactNode } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/theme';

const NOTCH_W = 28;
const NOTCH_H = 10;

/** Place as the first child of a card with `position: relative`. */
export function Notch() {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" style={styles.notch}>
      <Svg width={NOTCH_W} height={NOTCH_H} viewBox={`0 0 ${NOTCH_W} ${NOTCH_H}`}>
        {/* A half ellipse hanging from the top edge. */}
        <Path d={`M0 0 H${NOTCH_W} A${NOTCH_W / 2} ${NOTCH_H} 0 0 1 0 0 Z`} fill={colors.canvas} />
      </Svg>
    </View>
  );
}

const SCOOP_RADIUS = 34;
const INVERSE = 20;
const GAP = 8;

/**
 * Holds a pill in the card's bottom-right corner. The slot paints canvas with a 34 top-left
 * radius and adds the two inverse corners. Place as the last child of a card with
 * `position: relative` and no `overflow: hidden`.
 */
export function CutOutSlot({ children, offset = 0 }: { children: ReactNode; offset?: number }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.slot, { right: -offset, bottom: -offset, backgroundColor: colors.canvas, borderTopLeftRadius: SCOOP_RADIUS }]}>
      <InverseCorner color={colors.canvas} style={styles.inverseTop} />
      <InverseCorner color={colors.canvas} style={styles.inverseLeft} />
      {children}
    </View>
  );
}

/** A 20 square in canvas with a quarter circle cut from its top-left: the inside of a curve. */
function InverseCorner({ color, style }: { color: string; style: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[styles.inverse, style]}>
      <Svg width={INVERSE} height={INVERSE} viewBox={`0 0 ${INVERSE} ${INVERSE}`}>
        <Path d={`M${INVERSE} 0 V${INVERSE} H0 A${INVERSE} ${INVERSE} 0 0 0 ${INVERSE} 0 Z`} fill={color} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  notch: { position: 'absolute', top: 0, left: '50%', marginLeft: -NOTCH_W / 2, zIndex: 1 },
  slot: { position: 'absolute', paddingTop: GAP, paddingLeft: GAP },
  inverse: { position: 'absolute', width: INVERSE, height: INVERSE },
  inverseTop: { top: -INVERSE, right: 0 },
  inverseLeft: { bottom: 0, left: -INVERSE },
});
