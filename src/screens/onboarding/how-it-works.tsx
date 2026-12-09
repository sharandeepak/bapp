// Onboarding step 4, design `onb-4`: the three ways bapp spots a payment and the on-device
// privacy promise (SPEC.md F1 step 4). "Set up in 4 steps" goes to Notification access on
// Android, straight to You're set elsewhere. "Skip" jumps to You're set with every source off.
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ShieldIcon, type IconProps } from '@/components/icons';
import { Notch } from '@/components/shapes';
import { useHaptics } from '@/hooks/use-haptics';
import { useOnboardingNav } from '@/hooks/use-onboarding';
import { fontFamily, tint, tintAlpha, useTheme } from '@/theme';

import { BellIcon, LayersIcon, MessageIcon } from '../settings/icons';
import { OnboardingFrame } from './frame';
import { Card, goToStep, IconCircle, rowDivider, stepHref } from './parts';

export function OnboardingHowItWorks() {
  const { colors, type, radii, size } = useTheme();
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
        <Source icon={BellIcon} title="UPI app notifications" tag={{ text: 'Main', bg: colors.ink, fg: colors.onInk }} line="Your UPI app posts one after every payment. Works for any amount." />
        <Source icon={MessageIcon} title="Bank SMS" tag={{ text: 'Backup', bg: colors.cardAlt, fg: colors.text }} line="Confirms payments. Some banks stop SMS for ₹500 or less from 1 Jan 2027." />
        <Source icon={LayersIcon} title="Wallet card" line="Asks which wallet the first time you pay a new shop." last />
      </Card>
      <View style={[styles.privacy, { backgroundColor: tint(colors.success, tintAlpha.successTag), borderRadius: radii.card }]} testID="privacy-card">
        <Notch />
        <View style={[styles.shield, { width: size.iconButton, height: size.iconButton, backgroundColor: colors.card }]}>
          <ShieldIcon color={colors.successInk} size={22} />
        </View>
        <View style={styles.grow}>
          <Text style={[type.cardTitle, { color: colors.successInk }]}>Everything stays on this phone</Text>
          <Text style={[type.label, { color: colors.successInk }]}>bapp has no account and no server. It reads the amount, who you paid and the time. Nothing is uploaded.</Text>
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
  const { colors, type, radii } = useTheme();
  return (
    <View style={[styles.source, rowDivider(last, colors.hairline)]}>
      <IconCircle icon={icon} />
      <View style={styles.grow}>
        <View style={styles.titleRow}>
          <Text style={[type.body, styles.medium, { color: colors.text }]}>{title}</Text>
          {tag ? (
            <View style={[styles.tag, { backgroundColor: tag.bg, borderRadius: radii.pill }]}>
              <Text style={[type.micro, { color: tag.fg }]}>{tag.text}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[type.label, { color: colors.textMuted }]}>{line}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  source: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 14 },
  grow: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  medium: { fontFamily: fontFamily.medium },
  tag: { paddingHorizontal: 8, paddingVertical: 3 },
  privacy: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 20, position: 'relative' },
  shield: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
