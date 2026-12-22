// Fades a scrolling screen out under something pinned to the bottom: the floating nav, or the two
// answers on a subscription.
import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

/**
 * Canvas colour from 0 to full opacity, so rows scrolled under it dissolve instead of being cut.
 * `solidAt`: how far down it is fully solid, 1 for the bottom edge.
 */
export function BottomFade({ color, height, solidAt = 1 }: { color: string; height: number; solidAt?: number }) {
  // Each gradient needs its own id: on web every inline SVG shares one id space.
  const id = `fade${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View pointerEvents="none" style={[styles.fade, { height }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset={solidAt} stopColor={color} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({ fade: { position: 'absolute', left: 0, right: 0, bottom: 0 } });
