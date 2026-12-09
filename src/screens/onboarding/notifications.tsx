// Onboarding step 5, design `onb-5`: Notification access (SPEC.md F1 step 5, section 10). "Open
// Notification access" opens Android's list; on return the button crossfades to "Allowed" and
// "Read payment notifications" turns on. "Switch greyed out in Android?" pushes the help screen.
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { TextLink } from '@/components/button';
import { ChevronDownIcon } from '@/components/icons';
import { UpiAppLogo } from '@/components/upi-app';
import { permissionCardView } from '@/hooks/use-camera-permission';
import { useHaptics } from '@/hooks/use-haptics';
import { useNotificationAccessStep, useOnboardingNav } from '@/hooks/use-onboarding';
import { fontFamily, useTheme } from '@/theme';

import { OnboardingFrame } from './frame';
import { AllowBlock, Card, CheckLine, goToStep, NOTIFICATIONS_HELP_HREF } from './parts';

export function OnboardingNotifications() {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const nav = useOnboardingNav('notifications');
  const access = useNotificationAccessStep();

  const next = () => {
    void haptics.impact('light');
    goToStep(nav.next);
  };
  const notNow = () => {
    void haptics.selection();
    goToStep(nav.next);
  };

  const view = access.state.status === 'ready' ? permissionCardView(access.state.data) : access.state.status;

  return (
    <OnboardingFrame
      step="notifications"
      title="Read payment notifications"
      subtitle="Step 1 of 4. bapp sees a payment the moment your UPI app reports it."
      cta={nav.cta}
      onNext={next}
      footerNote={
        access.openerState.status === 'error' ? (
          <AppText variant="label" style={[styles.center, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
            {"Couldn't open Android settings. Open Settings > Notifications > Notification access yourself."}
          </AppText>
        ) : null
      }
      testID="onboarding-notifications-screen"
    >
      <Card testID="notification-card">
        <View style={[styles.sample, { backgroundColor: colors.cardAlt, borderRadius: 16 }]} accessibilityLabel="Example notification: ₹120 paid to Sharma Tea Stall, from GPay">
          <View style={styles.sampleHead}>
            <UpiAppLogo app={{ id: 'gpay', name: 'GPay', short: 'G' }} size={20} />
            <AppText variant="label" style={{ color: colors.textMuted }}>GPay · now</AppText>
          </View>
          <AppText variant="body" style={{ fontFamily: fontFamily.medium, color: colors.text }}>₹120 paid to Sharma Tea Stall</AppText>
        </View>
        <View style={styles.result}>
          <ChevronDownIcon color={colors.textMuted} size={18} />
          <AppText variant="label" style={{ fontFamily: fontFamily.medium, color: colors.successInk }}>bapp adds ₹120 to Food</AppText>
        </View>
        <AllowBlock
          view={view}
          allowLabel="Open Notification access"
          onAllow={access.open}
          onNotNow={notNow}
          deniedText="Notification access is off. Turn on bapp in the list."
          unavailableText="Reading notifications works in the Android app only."
          onRetry={access.retry}
          testID="notification-access"
        />
      </Card>
      <Card notch>
        <View style={styles.columns}>
          <View style={styles.column}>
            <AppText variant="body" style={{ fontFamily: fontFamily.medium, color: colors.text }}>bapp reads</AppText>
            <CheckLine ok text="The amount" />
            <CheckLine ok text="Who you paid" />
            <CheckLine ok text="The time" />
          </View>
          <View style={styles.column}>
            <AppText variant="body" style={{ fontFamily: fontFamily.medium, color: colors.text }}>It ignores</AppText>
            <CheckLine ok={false} text="Chats and OTPs" />
            <CheckLine ok={false} text="Other apps" />
            <CheckLine ok={false} text="The full text" />
          </View>
        </View>
      </Card>
      <View style={styles.center}>
        <TextLink
          label="Switch greyed out in Android?"
          onPress={() => {
            void haptics.selection();
            router.push(NOTIFICATIONS_HELP_HREF);
          }}
          testID="notification-help-link"
        />
      </View>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  sample: { paddingVertical: 12, paddingHorizontal: 14, gap: 4 },
  sampleHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  result: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  columns: { flexDirection: 'row', gap: 12 },
  column: { flex: 1, gap: 8 },
  center: { alignItems: 'center', textAlign: 'center' },
});
