// Pieces shared by Home, Settings, Payment detection, Subscriptions and onboarding: the card, the
// status crossfade, check and cross lines, warning notes, icon circles and the status pill.
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { AlertIcon, CheckIcon, CloseIcon, type IconProps, InfoIcon } from '@/components/icons';
import { Notch } from '@/components/shapes';
import { motion, tint, tintAlpha, useTheme } from '@/theme';

type Icon = (props: IconProps) => ReactNode;

/**
 * A status that crossfades in: "Allowed", or a row's pill after an answer. Reduce Motion keeps the
 * fade at its short 160 ms length (SPEC.md section 9) instead of skipping it.
 */
export function useCrossfadeIn() {
  const { reduceMotion } = useTheme();
  return reduceMotion ? FadeIn.duration(motion.duration.reducedFade).reduceMotion(ReduceMotion.Never) : FadeIn.duration(motion.duration.standard);
}

/** The way out of the same crossfade, `duration` long without Reduce Motion. */
export function useCrossfadeOut(duration: number = motion.duration.standard) {
  const { reduceMotion } = useTheme();
  return reduceMotion ? FadeOut.duration(motion.duration.reducedFade).reduceMotion(ReduceMotion.Never) : FadeOut.duration(duration);
}

export function Card({ children, notch, row, testID }: { children: ReactNode; notch?: boolean; row?: boolean; testID?: string }) {
  const { colors, radii } = useTheme();
  return (
    <View style={[styles.card, row ? styles.rowCard : null, { backgroundColor: colors.card, borderRadius: radii.card }]} testID={testID}>
      {notch ? <Notch /> : null}
      {children}
    </View>
  );
}

/** A check (kept) or cross (ignored) line. */
export function CheckLine({ text, ok }: { text: string; ok: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={styles.line}>
      {ok ? <CheckIcon color={colors.successInk} size={18} /> : <CloseIcon color={colors.dangerInk} size={18} />}
      <AppText variant="label" style={[styles.grow, { color: colors.text }]}>{text}</AppText>
    </View>
  );
}

/** A warning-tinted note card, such as the 1 Jan 2027 SMS change. */
export function WarningNote({ text, icon = 'alert', children, testID }: { text: string; icon?: 'alert' | 'info'; children?: ReactNode; testID?: string }) {
  const { colors, radii } = useTheme();
  const IconComponent = icon === 'alert' ? AlertIcon : InfoIcon;
  return (
    <View style={[styles.note, { backgroundColor: tint(colors.warning, tintAlpha.warningTag), borderRadius: radii.card }]} testID={testID}>
      <View style={styles.line}>
        <IconComponent color={colors.warningInk} size={20} />
        <AppText variant="label" style={[styles.grow, { color: colors.warningInk }]}>{text}</AppText>
      </View>
      {children}
    </View>
  );
}

/** A 40 icon circle on the card's second surface. */
export function IconCircle({ icon: IconComponent }: { icon: Icon }) {
  const { colors, size } = useTheme();
  return (
    <View style={[styles.circle, { width: size.iconButtonInRow, height: size.iconButtonInRow, backgroundColor: colors.cardAlt }]}>
      <IconComponent color={colors.text} size={20} />
    </View>
  );
}

/** A status tag: On, Working, Not checked, Off, Not now, Android app only. */
export function Pill({ pill, testID }: { pill: { text: string; tone: 'success' | 'warning' | 'muted' }; testID?: string }) {
  const { colors, radii } = useTheme();
  const look =
    pill.tone === 'success'
      ? { bg: tint(colors.success, tintAlpha.successTag), fg: colors.successInk }
      : pill.tone === 'warning'
        ? { bg: tint(colors.warning, tintAlpha.warningTag), fg: colors.warningInk }
        : { bg: colors.cardAlt, fg: colors.textMuted };
  return (
    <View style={[styles.pill, { backgroundColor: look.bg, borderRadius: radii.pill }]} testID={testID}>
      <AppText variant="micro" style={{ color: look.fg }} numberOfLines={1}>
        {pill.text}
      </AppText>
    </View>
  );
}

/** A row divider inside a list card. */
export function rowDivider(last: boolean, hairline: string) {
  return { borderBottomColor: hairline, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth * 2 };
}

const styles = StyleSheet.create({
  card: { padding: 20, gap: 14, position: 'relative' },
  rowCard: { paddingHorizontal: 16, paddingVertical: 4, gap: 0 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  grow: { flex: 1 },
  note: { paddingVertical: 16, paddingHorizontal: 20, gap: 12 },
  circle: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3 },
});
