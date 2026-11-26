// Shared stand-in body for screens that later PRs build. Delete this folder once every
// screen that imports it has its real UI.
// Uses React Native Text rather than @expo/ui Text: the custom Poppins family must resolve
// through expo-font on every platform, which React Native Text guarantees.
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';

type Props = {
  title: string;
  /** Shown under the title, for example a route param. */
  detail?: string;
  testID: string;
};

export function PlaceholderScreen({ title, detail, testID }: Props) {
  const { colors, type, spacing } = useTheme();

  return (
    <View
      testID={testID}
      style={[styles.fill, { backgroundColor: colors.canvas, padding: spacing.gutter, gap: spacing.cardGap }]}
    >
      <Text accessibilityRole="header" style={[type.greeting, styles.centre, { color: colors.text }]}>
        {title}
      </Text>
      {detail ? <Text style={[type.label, styles.centre, { color: colors.textMuted }]}>{detail}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centre: { textAlign: 'center' },
});
