// Press feedback from design/README.md ("Motion and haptics"): cards, tiles and pills press
// to 97%, circle buttons to 94%, both on the snappy spring. With Reduce Motion on, the
// pressed view dims with the 160 ms crossfade instead of scaling.
import type { ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { motion, useTheme } from '@/theme';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  /** Style for the scaled view. Size, colour and layout go here. */
  style?: StyleProp<ViewStyle>;
  /** Style for the outer Pressable, for flex sizing inside a row. */
  containerStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
};

const REDUCED_PRESS_OPACITY = 0.7;

/**
 * Press scale for a custom layout where the pressable area is not the whole scaled view,
 * such as a pill with a second button inside. Spread the handlers on the Pressable and put
 * `animatedStyle` on the view that should scale.
 */
export function usePressScale(scale: number = motion.pressScale) {
  const { reduceMotion } = useTheme();
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => {
    if (reduceMotion) {
      return { opacity: withTiming(pressed.get() ? REDUCED_PRESS_OPACITY : 1, motion.reducedFade) };
    }
    return { transform: [{ scale: withSpring(pressed.get() ? scale : 1, motion.spring.snappy) }] };
  });

  return { pressed, animatedStyle };
}

function ScalePressable({ scale, style, containerStyle, children, onPressIn, onPressOut, ...rest }: Props & { scale: number }) {
  const { pressed, animatedStyle } = usePressScale(scale);

  return (
    <Pressable
      {...rest}
      style={containerStyle}
      onPressIn={(event) => {
        pressed.set(1);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        pressed.set(0);
        onPressOut?.(event);
      }}
    >
      <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>
    </Pressable>
  );
}

/** Cards, tiles, chips and pills: scales to 97% on press. */
export function PressScale(props: Props) {
  return <ScalePressable {...props} scale={motion.pressScale} />;
}

/** Circle buttons (nav tabs, Scan, icon buttons): scales to 94% on press. */
export function CirclePressable(props: Props) {
  return <ScalePressable {...props} scale={motion.circlePressScale} />;
}
