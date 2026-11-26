// Accessible name for the @expo/ui Switch inside Toggle. On web the universal Switch has no
// way to name its input, so the label stays on the Host (see toggle.tsx).
import type { SwitchProps } from '@expo/ui';

export function toggleLabelModifiers(_label: string): SwitchProps['modifiers'] {
  return undefined;
}
