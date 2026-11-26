// Shared onboarding chrome from design `onb-1` to `onb-4`: back circle (from step 2), progress
// bar with "n of 4", a scrolling body, and the primary pill pinned to the bottom.
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, PrimaryPill } from '@/components/button';
import { BackIcon } from '@/components/icons';
import { ProgressBar } from '@/components/progress-bar';
import { useTheme } from '@/theme';

const STEPS = 4;
const PROGRESS_HEIGHT = 6;

type Props = {
  step: 1 | 2 | 3 | 4;
  title?: string;
  subtitle?: string;
  cta: string;
  onNext: () => void;
  ctaDisabled?: boolean;
  /** Shown above the pill, such as an error with the reason Continue is off. */
  footerNote?: ReactNode;
  children: ReactNode;
  /** Sheets and toasts: rendered last, over everything. */
  overlay?: ReactNode;
  testID: string;
};

export function OnboardingFrame({ step, title, subtitle, cta, onNext, ctaDisabled, footerNote, children, overlay, testID }: Props) {
  const { colors, type, spacing, size } = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 16) + 18;

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID={testID}>
      <View style={[styles.header, { paddingTop: insets.top + 10, paddingHorizontal: spacing.gutter, minHeight: insets.top + 10 + size.iconButton }]}>
        {step > 1 ? <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={() => router.back()} testID="onboarding-back" /> : null}
        <ProgressBar
          progress={step / STEPS}
          fillColor={colors.ink}
          trackColor={colors.hairline}
          accessibilityLabel={`Step ${step} of ${STEPS}`}
          style={[styles.progress, { height: PROGRESS_HEIGHT }]}
        />
        <Text style={[type.micro, { color: colors.textMuted }]}>{`${step} of ${STEPS}`}</Text>
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={[styles.body, { paddingHorizontal: spacing.gutter, paddingBottom: spacing.gutter }]} keyboardShouldPersistTaps="handled">
        {title ? (
          <View style={styles.titles}>
            <Text accessibilityRole="header" style={[type.greeting, { color: colors.text }]}>
              {title}
            </Text>
            {subtitle ? <Text style={[type.body, { color: colors.textMuted }]}>{subtitle}</Text> : null}
          </View>
        ) : null}
        {children}
      </ScrollView>
      <View style={[styles.footer, { paddingHorizontal: spacing.gutter, paddingBottom: bottom }]}>
        {footerNote}
        <PrimaryPill label={cta} onPress={onNext} disabled={ctaDisabled} testID="onboarding-next" />
      </View>
      {overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  progress: { flex: 1 },
  body: { paddingTop: 20, gap: 20 },
  titles: { gap: 4 },
  footer: { paddingTop: 12, gap: 10 },
});
