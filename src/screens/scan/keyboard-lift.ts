// Lifts the Scan source card above the software keyboard on Android and iOS. The card sits
// `bottomOffset` above the screen's bottom edge, so it moves up by the keyboard height less that
// gap, plus a 12 gap above the keys. It tracks the keyboard's own animation frame by frame.
import { useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated';

const GAP = 12;

export function useKeyboardLift(bottomOffset: number) {
  const keyboard = useAnimatedKeyboard();
  return useAnimatedStyle(() => ({ transform: [{ translateY: -Math.max(0, keyboard.height.get() - bottomOffset + GAP) }] }));
}
