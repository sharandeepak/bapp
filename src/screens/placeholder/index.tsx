// Shared stand-in body for screens that later PRs build. Delete this folder once every
// screen that imports it has its real UI.
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { useLayout, useTheme } from '@/theme';

type Props = {
  title: string;
  /** Shown under the title, for example a route param. */
  detail?: string;
  testID: string;
};

export function PlaceholderScreen({ title, detail, testID }: Props) {
  const { colors, spacing } = useTheme();
  const { gutter } = useLayout();

  return (
    <View testID={testID} style={[styles.fill, { backgroundColor: colors.canvas, padding: gutter, gap: spacing.cardGap }]}>
      <AppText variant="greeting" accessibilityRole="header" style={[styles.centre, { color: colors.text }]}>
        {title}
      </AppText>
      {detail ? (
        <AppText variant="label" style={[styles.centre, { color: colors.textMuted }]}>
          {detail}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centre: { textAlign: 'center' },
});
