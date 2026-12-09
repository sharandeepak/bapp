// Screen states from the design system ("Empty and error states"), plus a loading skeleton
// for the gap README lists (no loading state in the design):
// - EmptyState: a 56 icon circle, title and one line, centred in a card.
// - ErrorState: a danger-tinted alert circle, "Couldn't save", "Your changes are still here."
//   and a "Try again" pill.
// - LoadingState: skeleton rows (circle and two bars) that pulse gently; static with Reduce Motion.
import { type ReactNode, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { SecondaryPill } from '@/components/button';
import { AlertIcon, CheckIcon, type IconProps, ResetIcon } from '@/components/icons';
import { motion, tint, useTheme } from '@/theme';

const CIRCLE = 56;
const ERROR_TINT = 0.14;

type CardProps = { children: ReactNode; bare?: boolean; testID?: string };

function StateCard({ children, bare, testID }: CardProps) {
  const { colors, radii } = useTheme();
  return (
    <View testID={testID} style={[styles.card, !bare && { borderRadius: radii.card, backgroundColor: colors.card }]}>
      {children}
    </View>
  );
}

type EmptyStateProps = {
  title: string;
  line: string;
  /** Defaults to the success check ("Nothing to review"). The calendar suits "No entries in this range". */
  icon?: (props: IconProps) => ReactNode;
  /** Muted icon instead of success ink. */
  neutralIcon?: boolean;
  /** Drop the card when the state sits inside a card that is already there. */
  bare?: boolean;
  testID?: string;
};

export function EmptyState({ title, line, icon: IconComponent = CheckIcon, neutralIcon, bare, testID }: EmptyStateProps) {
  const { colors } = useTheme();
  return (
    <StateCard bare={bare} testID={testID}>
      <View style={[styles.circle, { backgroundColor: colors.cardAlt }]}>
        <IconComponent color={neutralIcon ? colors.text : colors.successInk} size={24} />
      </View>
      <AppText variant="cardTitle" accessibilityRole="header" style={[styles.center, { color: colors.text }]}>
        {title}
      </AppText>
      <AppText variant="label" style={[styles.center, { color: colors.textMuted }]}>
        {line}
      </AppText>
    </StateCard>
  );
}

type ErrorStateProps = {
  onRetry: () => void;
  title?: string;
  line?: string;
  retryLabel?: string;
  bare?: boolean;
  testID?: string;
};

export function ErrorState({ onRetry, title = "Couldn't save", line = 'Your changes are still here.', retryLabel = 'Try again', bare, testID }: ErrorStateProps) {
  const { colors } = useTheme();
  return (
    <StateCard bare={bare} testID={testID}>
      <View style={[styles.circle, { backgroundColor: tint(colors.danger, ERROR_TINT) }]}>
        <AlertIcon color={colors.dangerInk} size={24} />
      </View>
      <AppText variant="cardTitle" accessibilityRole="header" style={[styles.center, { color: colors.text }]}>
        {title}
      </AppText>
      <AppText variant="label" style={[styles.center, { color: colors.textMuted }]}>
        {line}
      </AppText>
      <View style={styles.retry}>
        <SecondaryPill label={retryLabel} icon={ResetIcon} surface="card" onPress={onRetry} />
      </View>
    </StateCard>
  );
}

type LoadingStateProps = {
  /** Skeleton entry rows to show. */
  rows?: number;
  bare?: boolean;
  testID?: string;
};

const PULSE_LOW = 0.45;

export function LoadingState({ rows = 3, bare, testID }: LoadingStateProps) {
  const { colors, radii, reduceMotion } = useTheme();
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      pulse.set(1);
      return;
    }
    pulse.set(withRepeat(withTiming(PULSE_LOW, { duration: motion.duration.emphasis * 2, easing: motion.easing.standard }), -1, true));
    return () => cancelAnimation(pulse);
  }, [pulse, reduceMotion]);

  const style = useAnimatedStyle(() => ({ opacity: pulse.get() }));

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={[styles.skeleton, !bare && { borderRadius: radii.card, backgroundColor: colors.card }]}
    >
      <Animated.View style={style}>
        {Array.from({ length: rows }, (_, i) => (
          <View key={i} style={styles.skeletonRow}>
            <View style={[styles.skeletonCircle, { backgroundColor: colors.cardAlt }]} />
            <View style={styles.skeletonText}>
              <View style={[styles.bar, styles.barWide, { backgroundColor: colors.cardAlt }]} />
              <View style={[styles.bar, styles.barNarrow, { backgroundColor: colors.cardAlt }]} />
            </View>
            <View style={[styles.bar, styles.barAmount, { backgroundColor: colors.cardAlt }]} />
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 24, alignItems: 'center', gap: 6 },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  center: { textAlign: 'center' },
  retry: { marginTop: 8 },
  skeleton: { paddingHorizontal: 20, paddingVertical: 8 },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  skeletonCircle: { width: 44, height: 44, borderRadius: 22 },
  skeletonText: { flex: 1, gap: 8 },
  bar: { height: 12, borderRadius: 6 },
  barWide: { width: '70%' },
  barNarrow: { width: '40%' },
  barAmount: { width: 48 },
});
