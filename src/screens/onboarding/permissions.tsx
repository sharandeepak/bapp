// Onboarding step 4, design `onb-4`: camera, then SMS, each with "Not now" (SPEC.md F1 step 4,
// section 10). Finish saves everything, fires the success haptic and lands on Home.
import type { ReactNode } from 'react';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { PrimaryPill, TextLink } from '@/components/button';
import { CheckIcon, type IconProps } from '@/components/icons';
import { Notch } from '@/components/shapes';
import { permissionCardView, type PermissionCardView, useCameraPermission } from '@/hooks/use-camera-permission';
import { useFinishOnboarding } from '@/hooks/use-onboarding';
import { useSmsPermission } from '@/hooks/use-sms-permission';
import { motion, tint, useTheme } from '@/theme';

import { CameraIcon, MessageIcon } from '../settings/icons';
import { OnboardingFrame } from './frame';

export function OnboardingPermissions() {
  const { colors, type } = useTheme();
  const camera = useCameraPermission();
  const sms = useSmsPermission();
  const done = useFinishOnboarding();
  const [skipped, setSkipped] = useState({ camera: false, sms: false });

  const running = done.state.status === 'running';
  const failure = done.state.status === 'error' ? done.state.error.message : done.problem;

  return (
    <OnboardingFrame
      step={4}
      title="Permissions"
      subtitle="Two things make paying three taps."
      cta={running ? 'Setting up…' : done.state.status === 'error' ? 'Try again' : 'Finish'}
      onNext={() => void done.finish()}
      ctaDisabled={running}
      footerNote={
        failure ? (
          <Text style={[type.label, styles.center, { color: colors.dangerInk }]} accessibilityLiveRegion="polite" testID="onboarding-error">
            {`Couldn't finish setup. ${failure}`}
          </Text>
        ) : null
      }
      testID="onboarding-permissions-screen"
    >
      <View style={styles.cards}>
        <PermissionCard
          icon={CameraIcon}
          title="Camera"
          reason="To scan shop QR codes"
          view={camera.state.status === 'ready' ? permissionCardView(camera.state.permission) : camera.state.status}
          skipped={skipped.camera}
          deniedText="Camera is off. Allow it in system settings. Gallery and paste still work."
          unavailableText="No camera here. Gallery and paste still work."
          onAllow={() => void camera.request()}
          onNotNow={() => setSkipped((s) => ({ ...s, camera: true }))}
          testID="camera-card"
        />
        <PermissionCard
          icon={MessageIcon}
          title="SMS"
          reason="We read only bank debit SMS to mark payments as paid. Nothing leaves your phone."
          view={sms.state.status === 'ready' ? permissionCardView(sms.state.permission) : sms.state.status}
          skipped={skipped.sms}
          deniedText="SMS is off. Payments end as Not verified after 30 minutes."
          unavailableText="Unavailable here. SMS reading works in the Android app only. Payments end as Not verified after 30 minutes."
          onAllow={() => void sms.request().catch(() => undefined)}
          onNotNow={() => setSkipped((s) => ({ ...s, sms: true }))}
          notch
          testID="sms-card"
        />
      </View>
    </OnboardingFrame>
  );
}

type CardProps = {
  icon: (props: IconProps) => ReactNode;
  title: string;
  reason: string;
  view: PermissionCardView | 'loading' | 'error';
  skipped: boolean;
  deniedText: string;
  unavailableText: string;
  onAllow: () => void;
  onNotNow: () => void;
  notch?: boolean;
  testID: string;
};

function PermissionCard({ icon: IconComponent, title, reason, view, skipped, deniedText, unavailableText, onAllow, onNotNow, notch, testID }: CardProps) {
  const { colors, type, radii, size } = useTheme();

  let action: ReactNode;
  if (view === 'allowed') {
    // Fades in over the standard duration (design `onb-4`); Reduce Motion shows it at once.
    action = (
      <Animated.View
        entering={FadeIn.duration(motion.duration.standard)}
        style={[styles.allowed, { backgroundColor: tint(colors.success, 0.16), borderRadius: radii.pill, height: size.secondaryPill }]}
        testID={`${testID}-allowed`}
      >
        <CheckIcon color={colors.successInk} size={18} />
        <Text style={[type.secondaryPill, { color: colors.successInk }]}>Allowed</Text>
      </Animated.View>
    );
  } else if (view === 'denied' || view === 'unavailable' || view === 'error') {
    action = (
      <Text style={[type.label, { color: colors.textMuted }]} testID={`${testID}-${view}`}>
        {view === 'denied' ? deniedText : view === 'unavailable' ? unavailableText : "Couldn't check this permission. You can allow it later in Settings."}
      </Text>
    );
  } else if (skipped) {
    action = (
      <Text style={[type.label, { color: colors.textMuted }]} testID={`${testID}-skipped`}>
        Skipped. You can allow it later.
      </Text>
    );
  } else if (view === 'ask') {
    action = (
      <View style={styles.actions}>
        <PrimaryPill label="Allow" onPress={onAllow} accessibilityLabel={`Allow ${title}`} testID={`${testID}-allow`} />
        <View style={styles.center}>
          <TextLink label="Not now" onPress={onNotNow} testID={`${testID}-not-now`} />
        </View>
      </View>
    );
  } else {
    action = <View style={{ height: size.secondaryPill }} />;
  }

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderRadius: radii.card }]} testID={testID}>
      {notch ? <Notch /> : null}
      <View style={styles.head}>
        <View style={[styles.circle, { width: size.iconButton, height: size.iconButton, backgroundColor: colors.cardAlt }]}>
          <IconComponent color={colors.text} size={size.icon} />
        </View>
        <View style={styles.text}>
          <Text style={[type.cardTitle, { color: colors.text }]}>{title}</Text>
          <Text style={[type.body, { color: colors.textMuted }]}>{reason}</Text>
        </View>
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  cards: { gap: 12 },
  card: { padding: 20, gap: 14, position: 'relative' },
  head: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  circle: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  actions: { gap: 4 },
  allowed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  center: { alignItems: 'center', textAlign: 'center' },
});
