// Android: the Compose Switch is its own TalkBack node, so the Host's label does not reach it.
// `semantics` gives the switch itself a content description.
import type { SwitchProps } from '@expo/ui';
import { semantics } from '@expo/ui/jetpack-compose/modifiers';

export function toggleLabelModifiers(label: string): SwitchProps['modifiers'] {
  return [semantics({ contentDescription: label })];
}
