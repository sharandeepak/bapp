// Web: the browser keyboard (on phones) resizes the viewport itself, and Reanimated's
// useAnimatedKeyboard is not available there (it logs a warning on every mount). No lift.
export function useKeyboardLift(_bottomOffset: number) {
  return null;
}
