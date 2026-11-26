// Motion tokens from SPEC.md section 9 and the design motion table
// (design/Wallets Design System.dc.html). All animation reads these values.
import { Easing, ReduceMotion } from 'react-native-reanimated';

export const duration = {
  micro: 120,
  standard: 240,
  emphasis: 360,
  /** Theme change: the whole app crossfades. */
  themeFade: 240,
  /** Reduce motion turns every animation into a crossfade of this length. */
  reducedFade: 160,
  /** Scan corners breathe once per cycle while searching. */
  scanBreathe: 1800,
  /** Pending spinner: one turn. */
  spinnerTurn: 900,
  /** Success toast stays this long. */
  toast: 2500,
} as const;

// Both springs are critically damped (damping = 2 * sqrt(stiffness)), so they settle without
// overshoot. Bouncy springs made option changes feel shaky.
export const spring = {
  /** Sheets, cards entering. */
  soft: { damping: 27, stiffness: 180 },
  /** Drag settle, scan corners snapping to a QR. */
  snappy: { damping: 36, stiffness: 320 },
} as const;

export const easing = {
  standard: Easing.bezier(0.2, 0, 0, 1),
} as const;

/** Press feedback: a short ease to the pressed scale and back. */
export const press = { duration: duration.micro, easing: easing.standard } as const;

/** A selection moving between options: the segmented pill slide. */
export const select = { duration: 200, easing: easing.standard } as const;

/**
 * Timing for the crossfades that replace motion when Reduce Motion is on. Reanimated skips
 * every animation under the system setting by default; `ReduceMotion.Never` keeps these
 * fades, because they are already the reduced form.
 */
export const reducedFade = {
  duration: duration.reducedFade,
  easing: easing.standard,
  reduceMotion: ReduceMotion.Never,
} as const;

/** Cards, tiles and pills press to 98.5%. */
export const pressScale = 0.985;
/** Circle buttons (nav tabs, Scan, icon buttons) press to 96%. */
export const circlePressScale = 0.96;
/** Scan corners breathe down to this scale. */
export const scanBreatheScale = 0.93;

export const list = {
  /** Rows fade in and rise this many points. */
  rise: 8,
  stagger: 30,
  maxStaggered: 8,
} as const;
