// Money text that counts to a new value over the standard duration (240 ms) when `amount`
// changes, as balances do after an SMS confirms a payment. The first render shows the value
// as is. With Reduce Motion the count jumps to the final value.
// A `display` amount is one line that shrinks to fit, down to 70% of its size.
import { useEffect, useRef, useState } from 'react';
import type { StyleProp, TextStyle } from 'react-native';

import { AppText } from '@/components/app-text';
import { displayINR } from '@/components/format';
import type { Paise } from '@/types/ledger';
import { motion, type TypeVariant, useTheme } from '@/theme';

type Props = {
  amount: Paise;
  /** Type-scale style. Defaults to `amount`. */
  variant?: TypeVariant;
  style?: StyleProp<TextStyle>;
  /** Prefix for screen readers, such as "Left this month". */
  accessibilityLabel?: string;
  numberOfLines?: number;
  testID?: string;
};

/** Ease-out cubic, close to the design's cubic-bezier(0.2, 0, 0, 1) for a short count. */
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Smallest size a `display` amount shrinks to before it would wrap. */
export const DISPLAY_MIN_SCALE = 0.7;

export function AmountText({ amount, variant = 'amount', style, accessibilityLabel, numberOfLines = 1, testID }: Props) {
  const { reduceMotion } = useTheme();
  const [shown, setShown] = useState(amount);
  const shownRef = useRef(amount);
  // With Reduce Motion the count is skipped; keep `shown` in step so turning it off later does
  // not show the amount from before the jump.
  if (reduceMotion && shown !== amount) setShown(amount);

  useEffect(() => {
    const from = shownRef.current;
    if (from === amount) return;
    if (reduceMotion) {
      // The render below shows `amount` directly; the count only tracks where it stands.
      shownRef.current = amount;
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / motion.duration.standard);
      // Whole rupees while counting; the exact value on the last frame.
      const value = t < 1 ? Math.round((from + (amount - from) * easeOut(t)) / 100) * 100 : amount;
      shownRef.current = value;
      setShown(value);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [amount, reduceMotion]);

  const label = displayINR(amount);
  const shrink = variant === 'display';
  return (
    <AppText
      variant={variant}
      style={style}
      numberOfLines={shrink ? 1 : numberOfLines}
      adjustsFontSizeToFit={shrink}
      minimumFontScale={shrink ? DISPLAY_MIN_SCALE : undefined}
      accessibilityLabel={accessibilityLabel ? `${accessibilityLabel}, ${label}` : label}
      testID={testID}
    >
      {displayINR(reduceMotion ? amount : shown)}
    </AppText>
  );
}
