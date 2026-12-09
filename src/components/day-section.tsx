// Day header inside an entries card ("Today", "Yesterday", "24 Nov"): 13 Regular muted,
// 10 above and 2 below, as in the `detail` and `activity` lists. The label comes from the hook.
import { StyleSheet } from 'react-native';

import { AppText } from '@/components/app-text';
import { useTheme } from '@/theme';

export function DaySection({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <AppText variant="label" accessibilityRole="header" style={[styles.label, { color: colors.textMuted }]}>
      {label}
    </AppText>
  );
}

const styles = StyleSheet.create({
  label: { paddingTop: 10, paddingBottom: 2 },
});
