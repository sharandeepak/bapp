// Onboarding step 4, design `onb-4`: the ways bapp spots a payment and the on-device
// privacy promise (SPEC.md F1 step 4). "Set up in 3 steps" goes to Bank SMS on Android, straight
// to You're set elsewhere. "Skip" jumps to You're set with every source off. With
// NOTIFICATION_READING on, UPI app notifications are the main source and SMS the backup.
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { ShieldIcon, type IconProps } from '@/components/icons';
import { Notch } from '@/components/shapes';
import { useHaptics } from '@/hooks/use-haptics';
import { useOnboardingNav } from '@/hooks/use-onboarding';
import { NOTIFICATION_READING } from '@/lib/features';
import { fontFamily, tint, tintAlpha, useTheme } from '@/theme';

import { BellIcon, LayersIcon, MailIcon, MessageIcon } from '../settings/icons';
import { OnboardingFrame } from './frame';
import { Card, goToStep, IconCircle, rowDivider, stepHref } from './parts';

export function OnboardingHowItWorks() {
  const { colors, radii, size } = useTheme();
  const haptics = useHaptics();
  const nav = useOnboardingNav('how-it-works');

  const next = () => {
    void haptics.impact('light');
    goToStep(nav.next);
  };
  const skip = () => {
    void haptics.impact('light');
    router.push(stepHref('done'));
  };

  return (
    <OnboardingFrame
      step="how-it-works"
      title="How bapp spots payments"
      subtitle="Pay in any UPI app. bapp notices and adds it to the right wallet."
      cta={nav.cta}
      onNext={next}
      ctaDisabled={!nav.ready}
      secondary={nav.onDevice ? { label: "Skip, I'll add payments myself", onPress: skip, testID: 'onboarding-skip' } : undefined}
      testID="onboarding-how-it-works-screen"
    >
      <Card row>
        {NOTIFICATION_READING ? (
          <>
            <Source icon={BellIcon} title="UPI app notifications" tag={{ text: 'Main', bg: colors.ink, fg: colors.onInk }} line="Your UPI app posts one after every payment. Works for any amount." />
            <Source icon={MessageIcon} title="Bank SMS" tag={{ text: 'Backup', bg: colors.cardAlt, fg: colors.text }} line="Confirms payments. Some banks stop SMS for ₹500 or less from 1 Jan 2027." />
          </>
        ) : (
          <>
            <Source icon={MessageIcon} title="Bank SMS" tag={{ text: 'Main', bg: colors.ink, fg: colors.onInk }} line="Your bank texts you when money leaves your account." />
            <Source icon={MailIcon} title="Bank email" tag={{ text: 'Backup', bg: colors.cardAlt, fg: colors.text }} line="For small payments. Some banks stop SMS for ₹500 or less from 1 Jan 2027." />
          </>
        )}
        <Source icon={LayersIcon} title="Wallet card" line="Asks which wallet the first time you pay a new shop." last />
      </Card>
      <View style={[styles.privacy, { backgroundColor: tint(colors.success, tintAlpha.successTag), borderRadius: radii.card }]} testID="privacy-card">
        <Notch />
        <View style={[styles.shield, { width: size.iconButton, height: size.iconButton, backgroundColor: colors.card }]}>
          <ShieldIcon color={colors.successInk} size={22} />
        </View>
        <View style={styles.grow}>
          <AppText variant="cardTitle" style={{ color: colors.successInk }}>Everything stays on this phone</AppText>
          <AppText variant="label" style={{ color: colors.successInk }}>bapp has no account and no server. It reads the amount, who you paid and the time. Nothing is uploaded.</AppText>
        </View>
      </View>
    </OnboardingFrame>
  );
}

type SourceProps = {
  icon: (props: IconProps) => ReactNode;
  title: string;
  tag?: { text: string; bg: string; fg: string };
  line: string;
  last?: boolean;
};

function Source({ icon, title, tag, line, last = false }: SourceProps) {
  const { colors, radii } = useTheme();
  return (
    <View style={[styles.source, rowDivider(last, colors.hairline)]}>
      <IconCircle icon={icon} />
      <View style={styles.grow}>
        <View style={styles.titleRow}>
          <AppText variant="body" style={[styles.medium, { color: colors.text }]}>{title}</AppText>
          {tag ? (
            <View style={[styles.tag, { backgroundColor: tag.bg, borderRadius: radii.pill }]}>
              <AppText variant="micro" style={{ color: tag.fg }}>{tag.text}</AppText>
            </View>
          ) : null}
        </View>
        <AppText variant="label" style={{ color: colors.textMuted }}>{line}</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  source: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 14 },
  grow: { flex: 1, gap: 2 },
  // Wraps so the tag drops under a long title at a large font size or on a narrow window.
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 },
  medium: { fontFamily: fontFamily.medium },
  tag: { paddingHorizontal: 8, paddingVertical: 3 },
  privacy: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 20, position: 'relative' },
  shield: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
