// Onboarding step 7, design `onb-7`: bank SMS as a backup (SPEC.md F1 step 7, section 10). Allow
// opens the Android SMS dialog and turns "Read bank SMS" on; "Allowed" crossfades in.
import { StyleSheet, Text, View } from 'react-native';

import { permissionCardView } from '@/hooks/use-camera-permission';
import { useHaptics } from '@/hooks/use-haptics';
import { useOnboardingNav } from '@/hooks/use-onboarding';
import { useSmsPermission } from '@/hooks/use-sms-permission';
import { fontFamily, useTheme } from '@/theme';

import { OnboardingFrame } from './frame';
import { AllowBlock, Card, CheckLine, goToStep, WarningNote } from './parts';

export function OnboardingSms() {
  const { colors, type } = useTheme();
  const haptics = useHaptics();
  const nav = useOnboardingNav('sms');
  const sms = useSmsPermission();

  const next = () => {
    void haptics.impact('light');
    goToStep(nav.next);
  };
  const allow = () => {
    void haptics.impact('light');
    void sms.request().catch(() => undefined);
  };

  const view = sms.state.status === 'ready' ? permissionCardView(sms.state.permission) : sms.state.status;
  const bold = { fontFamily: fontFamily.semiBold, color: colors.text };

  return (
    <OnboardingFrame
      step="sms"
      title="Bank SMS as a backup"
      subtitle="Step 3 of 4. SMS confirms a payment and catches any a notification missed."
      cta={nav.cta}
      onNext={next}
      testID="onboarding-sms-screen"
    >
      <Card testID="sms-card">
        <View style={[styles.sample, { backgroundColor: colors.cardAlt }]} accessibilityLabel="Example bank SMS: Rs 120 debited via UPI to sharmatea@ybl">
          <Text style={[type.label, { fontFamily: fontFamily.medium, color: colors.text }]}>AX-BANK</Text>
          <Text style={[type.label, { color: colors.textMuted }]}>
            <Text style={bold}>Rs 120</Text> debited from A/c XX1234 via UPI to <Text style={bold}>sharmatea@ybl</Text>. Ref <Text style={bold}>602412015547</Text>.
          </Text>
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
