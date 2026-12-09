// Shared onboarding chrome from design `onb-1` to `onb-9`: back circle (from step 2), progress
// bar with "n of 8" ("Done" on You're set), a scrolling body, and the primary pill pinned to
// the bottom with an optional text link under it ("Skip, I'll add payments myself").
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, PrimaryPill, TextLink } from '@/components/button';
import { BackIcon } from '@/components/icons';
import { ProgressBar } from '@/components/progress-bar';
import { onboardingProgress, type OnboardingStep } from '@/hooks/use-onboarding';
import { useTheme } from '@/theme';

const PROGRESS_HEIGHT = 6;

type Props = {
  step: OnboardingStep;
  title?: string;
  subtitle?: string;
  /** The bottom pill. Omit for a screen whose actions sit in its body (the greyed-out switch help). */
  cta?: string;
  onNext?: () => void;
  ctaDisabled?: boolean;
  /** A text link under the pill. */
  secondary?: { label: string; onPress: () => void; testID: string };
  /** Shown above the pill, such as an error with the reason Continue is off. */
  footerNote?: ReactNode;
  children: ReactNode;
  /** Sheets and toasts: rendered last, over everything. */
  overlay?: ReactNode;
  testID: string;
};

export function OnboardingFrame({ step, title, subtitle, cta, onNext, ctaDisabled, secondary, footerNote, children, overlay, testID }: Props) {
  const { colors, type, spacing, size } = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 16) + 18;
  const progress = onboardingProgress(step);
  const hasFooter = cta !== undefined || secondary !== undefined || footerNote !== undefined;

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID={testID}>
      <View style={[styles.header, { paddingTop: insets.top + 10, paddingHorizontal: spacing.gutter, minHeight: insets.top + 10 + size.iconButton }]}>
        {step !== 'welcome' ? <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={() => router.back()} testID="onboarding-back" /> : null}
        <ProgressBar
          progress={progress.fraction}
          fillColor={colors.ink}
          trackColor={colors.hairline}
          accessibilityLabel={step === 'done' ? 'Setup done' : `Step ${progress.label}`}
          style={[styles.progress, { height: PROGRESS_HEIGHT }]}
        />
        <Text style={[type.micro, { color: colors.textMuted }]}>{progress.label}</Text>
      </View>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[styles.body, { paddingHorizontal: spacing.gutter, paddingBottom: hasFooter ? spacing.gutter : bottom }]}
        keyboardShouldPersistTaps="handled"
      >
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
      {hasFooter ? (
        <View style={[styles.footer, { paddingHorizontal: spacing.gutter, paddingBottom: secondary ? bottom - 12 : bottom }]}>
          {footerNote}
          {cta !== undefined && onNext ? <PrimaryPill label={cta} onPress={onNext} disabled={ctaDisabled} testID="onboarding-next" /> : null}
          {secondary ? (
            <View style={styles.center}>
              <TextLink label={secondary.label} onPress={secondary.onPress} testID={secondary.testID} />
            </View>
          ) : null}
        </View>
      ) : null}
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
  center: { alignItems: 'center' },
});
