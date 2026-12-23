// Android: Compose's own Slider, because the universal one takes no colours and marks every step
// with a dot. It moves freely here and `onChange` gets whole steps.
import { Host } from '@expo/ui';
import { Slider } from '@expo/ui/jetpack-compose';
import { fillMaxWidth, semantics, testID as testIdModifier } from '@expo/ui/jetpack-compose/modifiers';

import { useTheme } from '@/theme';

import type { AmountSliderProps } from './types';

export function AmountSlider({ value, min, max, step, onChange, accessibilityLabel, testID }: AmountSliderProps) {
  const { colors, scheme, size } = useTheme();
  const move = (raw: number) => {
    const next = Math.round((raw - min) / step) * step + min;
    if (next !== value) onChange(next);
  };
  return (
    <Host colorScheme={scheme} matchContents={{ vertical: true }} style={{ alignSelf: 'stretch', minHeight: size.minTouch, justifyContent: 'center' }}>
      <Slider
        value={value}
        min={min}
        max={max}
        onValueChange={move}
        colors={{ thumbColor: colors.ink, activeTrackColor: colors.ink, inactiveTrackColor: colors.dash }}
        modifiers={[fillMaxWidth(), semantics({ contentDescription: accessibilityLabel }), ...(testID ? [testIdModifier(testID)] : [])]}
      />
    </Host>
  );
}
