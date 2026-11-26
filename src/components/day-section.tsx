// Day header inside an entries card ("Today", "Yesterday", "24 Nov"): 13 Regular muted,
// 10 above and 2 below, as in the `detail` and `activity` lists. The label comes from the hook.
import { StyleSheet, Text } from 'react-native';

import { useTheme } from '@/theme';

export function DaySection({ label }: { label: string }) {
  const { colors, type } = useTheme();
  return (
    <Text accessibilityRole="header" style={[type.label, styles.label, { color: colors.textMuted }]}>
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  label: { paddingTop: 10, paddingBottom: 2 },
});
