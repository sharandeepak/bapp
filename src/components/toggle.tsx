// Toggle: the @expo/ui universal Switch (Compose on Android, SwiftUI on iOS, an input on web),
// seeded with the ink token so the on track follows the design's ink. Disabled dims to 40%.
import { Host, Switch } from '@expo/ui';
import { Platform, StyleSheet } from 'react-native';

import { toggleLabelModifiers } from '@/components/toggle-label';
import { useTheme } from '@/theme';

type Props = {
  value: boolean;
  onValueChange: (value: boolean) => void;
  /** Read by screen readers. Settings rows show their own visible label beside the toggle. */
  accessibilityLabel: string;
  disabled?: boolean;
  testID?: string;
};

export function Toggle({ value, onValueChange, accessibilityLabel, disabled, testID }: Props) {
  const { colors, scheme, size } = useTheme();
  return (
    <Host
      matchContents
      colorScheme={scheme}
      seedColor={colors.ink}
      // Web reads this label; on Android and iOS the switch is its own node and gets it below.
      accessibilityLabel={accessibilityLabel}
      style={[styles.host, { minHeight: size.minTouch, opacity: disabled ? 0.4 : 1 }]}
    >
      <Switch value={value} onValueChange={onValueChange} disabled={disabled} testID={testID} modifiers={toggleLabelModifiers(accessibilityLabel)} />
    </Host>
  );
}

const styles = StyleSheet.create({
  // Web's switch is 36 by 22. Android's is 52 by 32, close to the drawn 48 by 30, so web grows to match.
  host: { justifyContent: 'center', ...(Platform.OS === 'web' ? { transform: [{ scale: 4 / 3 }], transformOrigin: 'right center' } : null) },
});
