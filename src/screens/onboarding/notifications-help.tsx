// Onboarding step 5 help, design `onb-5-help`: Android greys out Notification access for an app
// installed from a file until you allow restricted settings (SPEC.md section 10). Four taps
// through App info, ⋮, Allow restricted settings. "Try again" pops back to step 5.
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { PrimaryPill, TextLink } from '@/components/button';
import { useHaptics } from '@/hooks/use-haptics';
import { useNotificationAccessStep } from '@/hooks/use-onboarding';
import { fontFamily, useTheme } from '@/theme';

import { OnboardingFrame } from './frame';
import { Card, WarningNote } from './parts';

const STEPS: { lead: string; bold: string; tail: string }[] = [
  { lead: 'Tap ', bold: 'Open App info', tail: ' below.' },
  { lead: 'Tap ', bold: '⋮', tail: ' at the top right.' },
  { lead: 'Tap ', bold: 'Allow restricted settings', tail: ', then confirm.' },
  { lead: 'Come back and tap ', bold: 'Try again', tail: '.' },
];

export function OnboardingNotificationsHelp() {
  const { colors, type, size } = useTheme();
  const haptics = useHaptics();
  const access = useNotificationAccessStep();

  return (
    <OnboardingFrame
      step="notifications"
      title="Android blocked the switch"
      subtitle="Android does this for apps installed from a file. Unblock it in four taps."
      testID="onboarding-notifications-help-screen"
    >
      <Card>
        <View style={styles.list} accessibilityRole="list">
          {STEPS.map((step, i) => (
            <View key={step.bold} style={styles.item}>
              <View style={[styles.number, { width: 28, height: 28, backgroundColor: colors.ink }]}>
                <Text style={[type.label, { fontFamily: fontFamily.semiBold, color: colors.onInk }]}>{i + 1}</Text>
              </View>
              <Text style={[type.body, styles.grow, { color: colors.text }]}>
                {step.lead}
                <Text style={{ fontFamily: fontFamily.medium }}>{step.bold}</Text>
                {step.tail}
              </Text>
            </View>
          ))}
        </View>
        <View style={styles.actions}>
          <PrimaryPill label="Open App info" onPress={access.openAppInfo} testID="open-app-info" />
          <View style={[styles.center, { minHeight: size.minTouch }]}>
            <TextLink
              label="Try again"
              onPress={() => {
                void haptics.impact('light');
                router.back();
              }}
              testID="notification-help-try-again"
            />
          </View>
          {access.openerState.status === 'error' ? (
            <Text style={[type.label, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
              {"Couldn't open App info. Open Settings > Apps > bapp yourself."}
            </Text>
          ) : null}
        </View>
      </Card>
      <WarningNote icon="info" text="This only unblocks the switch. bapp still reads nothing until you turn it on." />
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  list: { gap: 14 },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  number: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1, paddingTop: 3 },
  actions: { gap: 4 },
  center: { alignItems: 'center', justifyContent: 'center' },
});
