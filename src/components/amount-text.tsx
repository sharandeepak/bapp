// Money text that counts to a new value over the standard duration (240 ms) when `amount`
// changes, as balances do after an SMS confirms a payment. The first render shows the value
// as is. With Reduce Motion the count jumps to the final value.
import { useEffect, useRef, useState } from 'react';
import { Text, type TextStyle, type StyleProp } from 'react-native';

import { displayINR } from '@/components/format';
import type { Paise } from '@/types/ledger';
import { motion, useTheme } from '@/theme';

type Props = {
  amount: Paise;
  style?: StyleProp<TextStyle>;
  /** Prefix for screen readers, such as "Left this month". */
  accessibilityLabel?: string;
  numberOfLines?: number;
  testID?: string;
};

/** Ease-out cubic, close to the design's cubic-bezier(0.2, 0, 0, 1) for a short count. */
const easeOut = (t: number) => 1 - (1 - t) ** 3;

export function AmountText({ amount, style, accessibilityLabel, numberOfLines = 1, testID }: Props) {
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
  return (
    <Text
      style={style}
      numberOfLines={numberOfLines}
      accessibilityLabel={accessibilityLabel ? `${accessibilityLabel}, ${label}` : label}
      testID={testID}
    >
      {displayINR(reduceMotion ? amount : shown)}
    </Text>
  );
}
