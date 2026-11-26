import type { ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { motion, useTheme } from '@/theme';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Circle button press: scales to 94% on the snappy spring. With Reduce Motion on, it dims
 * with a short fade instead of scaling.
 */
export function CirclePressable({ style, children, onPressIn, onPressOut, ...rest }: Props) {
  const { reduceMotion } = useTheme();
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => {
    if (reduceMotion) {
      return { opacity: withTiming(pressed.get() ? 0.7 : 1, motion.reducedFade) };
    }
    return { transform: [{ scale: withSpring(pressed.get() ? motion.circlePressScale : 1, motion.spring.snappy) }] };
  });

  return (
    <Pressable
      {...rest}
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
