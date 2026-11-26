// iOS: the SwiftUI Toggle is its own VoiceOver element, so the Host's label does not reach it.
import type { SwitchProps } from '@expo/ui';
import { accessibilityLabel } from '@expo/ui/swift-ui/modifiers';

export function toggleLabelModifiers(label: string): SwitchProps['modifiers'] {
  return [accessibilityLabel(label)];
}
