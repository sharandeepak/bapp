// Onboarding step 5, design `onb-7`: bank SMS (SPEC.md F1 step 5, section 10). Allow opens the
// Android SMS dialog and turns "Read bank SMS" on; "Allowed" crossfades in.
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { useAction } from '@/hooks/use-action';
import { permissionCardView } from '@/hooks/use-camera-permission';
import { useHaptics } from '@/hooks/use-haptics';
import { useOnboardingNav } from '@/hooks/use-onboarding';
import { useSmsPermission } from '@/hooks/use-sms-permission';
import { NOTIFICATION_READING } from '@/lib/features';
import { fontFamily, useTheme } from '@/theme';

import { OnboardingFrame } from './frame';
import { AllowBlock, Card, CheckLine, goToStep, SPENDING_HREF, WarningNote } from './parts';

export function OnboardingSms() {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const nav = useOnboardingNav('sms');
  const sms = useSmsPermission();
  const turnOn = useAction(sms.request);

  const view = sms.state.status === 'ready' ? permissionCardView(sms.state.data) : sms.state.status;

  const next = () => {
    // A second tap while the setting saves would push "Where it goes" twice.
    if (turnOn.isRunning()) return;
    void haptics.impact('light');
    if (view !== 'allowed') {
      goToStep(nav.next);
      return;
    }
    // SMS may have been allowed outside this step (App info, an earlier setup), which leaves "Read
    // bank SMS" off. Asking again shows no dialog and turns it on. A failed save shows on the card.
    void turnOn.run().then((permission) => {
      if (permission) router.push(SPENDING_HREF);
    });
  };
  const allow = () => {
    void haptics.impact('light');
    void sms.request().catch(() => undefined);
  };

  const bold = { fontFamily: fontFamily.semiBold, color: colors.text };

  return (
    <OnboardingFrame
      step="sms"
      title={NOTIFICATION_READING ? 'Bank SMS as a backup' : 'Bank SMS'}
      subtitle={`${nav.setupLabel}. ${NOTIFICATION_READING ? 'SMS confirms a payment and catches any a notification missed.' : 'bapp adds a payment when your bank texts you about it.'}`}
      cta={nav.cta}
      onNext={next}
      testID="onboarding-sms-screen"
    >
      <Card testID="sms-card">
        <View style={[styles.sample, { backgroundColor: colors.cardAlt }]} accessible accessibilityLabel="Example bank SMS: Rs 120 debited via UPI to sharmatea@ybl">
          <AppText variant="label" style={{ fontFamily: fontFamily.medium, color: colors.text }}>AX-BANK</AppText>
          <AppText variant="label" style={{ color: colors.textMuted }}>
            <AppText variant="label" style={bold}>Rs 120</AppText> debited from A/c XX1234 via UPI to <AppText variant="label" style={bold}>sharmatea@ybl</AppText>. Ref <AppText variant="label" style={bold}>602412015547</AppText>.
          </AppText>
        </View>
        <AllowBlock
          view={view}
          allowLabel="Allow SMS"
          onAllow={allow}
          onNotNow={() => {
            void haptics.selection();
            goToStep(nav.next);
          }}
          deniedText="SMS is off. Allow it in system settings."
          unavailableText="SMS reading works in the Android app only."
          onRetry={sms.retry}
          testID="sms"
        />
      </Card>
      <Card notch>
        <CheckLine ok text="Keeps the bold parts, never the message" />
        <CheckLine ok text="Reads only bank messages about money leaving your account" />
        <CheckLine ok={false} text="Never personal messages, OTPs or chats" />
      </Card>
      <WarningNote text="From 1 Jan 2027 some banks, like HDFC Bank, stop SMS for UPI payments of ₹500 or less." testID="sms-2027-note" />
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  sample: { borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, gap: 4 },
});
