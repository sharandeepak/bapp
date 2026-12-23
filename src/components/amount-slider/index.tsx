// A slider over whole steps: the @expo/ui universal one. index.android.tsx draws it in ink.
import { Host, Slider } from '@expo/ui';

import { useTheme } from '@/theme';

import type { AmountSliderProps } from './types';

export function AmountSlider({ value, min, max, step, onChange, accessibilityLabel, testID }: AmountSliderProps) {
  const { colors, scheme, size } = useTheme();
  return (
    <Host colorScheme={scheme} seedColor={colors.ink} matchContents={{ vertical: true }} accessibilityLabel={accessibilityLabel} style={{ alignSelf: 'stretch', minHeight: size.minTouch, justifyContent: 'center' }}>
      <Slider value={value} min={min} max={max} step={step} onValueChange={(next) => next !== value && onChange(next)} testID={testID} />
    </Host>
  );
}
