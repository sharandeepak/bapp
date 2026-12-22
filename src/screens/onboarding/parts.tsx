// Pieces shared by onboarding steps 4 to 9 and You're set (design `onb-4` to `onb-9`): cards,
// the allow block that crossfades to "Allowed", check and cross lists, notes, and the status pill.
import { type Href, router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { TextLink } from '@/components/button';
import { AlertIcon, CheckIcon, CloseIcon, InfoIcon, type IconProps } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { Notch } from '@/components/shapes';
import type { OnboardingStep } from '@/hooks/use-onboarding';
import type { StatusPill } from '@/hooks/use-payment-detection';
import { motion, tint, tintAlpha, useTheme } from '@/theme';

type Icon = (props: IconProps) => ReactNode;

/** The ink pill's opacity while it ignores taps. */
const DISABLED_INK = 0.5;

/** The route of an onboarding step. Each step id is its route name. */
export const stepHref = (step: OnboardingStep): Href => `/onboarding/${step}`;

/** The "Switch greyed out in Android?" help, pushed over step 5. */
export const NOTIFICATIONS_HELP_HREF: Href = '/onboarding/notifications-help';

/** "Where it goes", pushed over step 7 once bank SMS is allowed. */
export const SPENDING_HREF: Href = '/onboarding/spending';

/**
 * A status that crossfades in: "Allowed", or a row's pill after an answer. Reduce Motion keeps the
 * fade at its short 160 ms length (SPEC.md section 9) instead of skipping it.
 */
export function useCrossfadeIn() {
  const { reduceMotion } = useTheme();
  return reduceMotion ? FadeIn.duration(motion.duration.reducedFade).reduceMotion(ReduceMotion.Never) : FadeIn.duration(motion.duration.standard);
}

/** Continue and "Not now": push the next step. */
export const goToStep = (step: OnboardingStep | null) => {
  if (step) router.push(stepHref(step));
};

export function Card({ children, notch, row, testID }: { children: ReactNode; notch?: boolean; row?: boolean; testID?: string }) {
  const { colors, radii } = useTheme();
  return (
    <View style={[styles.card, row ? styles.rowCard : null, { backgroundColor: colors.card, borderRadius: radii.card }]} testID={testID}>
      {notch ? <Notch /> : null}
      {children}
    </View>
  );
}

export type AllowView = 'loading' | 'ask' | 'allowed' | 'denied' | 'unavailable' | 'error';

type AllowProps = {
  view: AllowView;
  allowLabel: string;
  /** What crossfades in once allowed. Default "Allowed". */
  allowedLabel?: string;
  /** The allow pill is dimmed and ignores taps, such as while Google's consent is open. */
  allowBusy?: boolean;
  onAllow: () => void;
  onNotNow: () => void;
  deniedText?: string;
  unavailableText: string;
  onRetry?: () => void;
  testID: string;
};

/** The ask pill and "Not now", or "Allowed" crossfading in. */
export function AllowBlock({ view, allowLabel, allowedLabel = 'Allowed', allowBusy, onAllow, onNotNow, deniedText, unavailableText, onRetry, testID }: AllowProps) {
  const { colors, radii, size } = useTheme();
  const fadeIn = useCrossfadeIn();
  if (view === 'allowed') {
    return (
      <Animated.View
        entering={fadeIn}
        style={[styles.allowed, { backgroundColor: tint(colors.success, tintAlpha.successTag), borderRadius: radii.pill, minHeight: size.secondaryPill }]}
        accessibilityLiveRegion="polite"
        testID={`${testID}-allowed`}
      >
        <CheckIcon color={colors.successInk} size={18} />
        <AppText variant="secondaryPill" style={[styles.shrink, { color: colors.successInk }]}>{allowedLabel}</AppText>
      </Animated.View>
    );
  }
  if (view === 'loading') return <View />;
  if (view === 'unavailable') {
    return (
      <AppText variant="label" style={{ color: colors.textMuted }} testID={`${testID}-unavailable`}>
        {unavailableText}
      </AppText>
    );
  }
  if (view === 'error') {
    return (
      <View style={styles.actions}>
        <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite" testID={`${testID}-error`}>
          {"Couldn't check this. Try again, or set it up later in Settings."}
        </AppText>
        <View style={styles.center}>{onRetry ? <TextLink label="Try again" onPress={onRetry} testID={`${testID}-retry`} /> : null}</View>
      </View>
    );
  }
  return (
    <View style={styles.actions}>
      {view === 'denied' && deniedText ? <AppText variant="label" style={{ color: colors.warningInk }} testID={`${testID}-denied`}>{deniedText}</AppText> : null}
      <InkButton label={allowLabel} onPress={onAllow} disabled={allowBusy} testID={`${testID}-allow`} />
      <View style={styles.center}>
        <TextLink label="Not now" onPress={onNotNow} testID={`${testID}-not-now`} />
      </View>
    </View>
  );
}

/**
 * The 44 ink pill for actions inside a card (design `onb-5` to `onb-8`). The 56 primary pill
 * stays for the screen's main action at the bottom.
 */
export function InkButton({ label, onPress, accessibilityLabel, compact, disabled, testID }: { label: string; onPress: () => void; accessibilityLabel?: string; compact?: boolean; disabled?: boolean; testID?: string }) {
  const { colors, radii, size } = useTheme();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      containerStyle={compact ? styles.selfCenter : null}
      style={[styles.inkButton, { minHeight: size.secondaryPill, borderRadius: radii.pill, backgroundColor: colors.ink, paddingHorizontal: compact ? 16 : 20, opacity: disabled ? DISABLED_INK : 1 }]}
    >
      <AppText variant="secondaryPill" style={{ color: colors.onInk }} numberOfLines={1}>
        {label}
      </AppText>
    </PressScale>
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

/** A muted line with a leading icon, under a card. */
export function MutedLine({ icon: IconComponent, text }: { icon: Icon; text: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.line, styles.inset]}>
      <IconComponent color={colors.textMuted} size={16} />
      <AppText variant="label" style={[styles.grow, { color: colors.textMuted }]}>{text}</AppText>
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
export function Pill({ pill, testID }: { pill: StatusPill; testID?: string }) {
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
  actions: { gap: 4 },
  // Padding lets a long "Connected: <address>" wrap inside the pill; one line stays at the 44 minimum.
  allowed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  shrink: { flexShrink: 1, textAlign: 'center' },
  center: { alignItems: 'center' },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  inset: { paddingHorizontal: 4 },
  grow: { flex: 1 },
  note: { paddingVertical: 16, paddingHorizontal: 20, gap: 12 },
  circle: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3 },
  inkButton: { alignItems: 'center', justifyContent: 'center' },
  selfCenter: { alignSelf: 'center' },
});
