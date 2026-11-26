// Motion tokens from SPEC.md section 9. All animation reads these values.
import { Easing } from 'react-native-reanimated';

export const duration = {
  micro: 120,
  standard: 240,
  emphasis: 360,
} as const;

export const spring = {
  soft: { damping: 18, stiffness: 180 },
  snappy: { damping: 22, stiffness: 320 },
} as const;

export const easing = {
  standard: Easing.bezier(0.2, 0, 0, 1),
} as const;

export const pressScale = 0.97;
