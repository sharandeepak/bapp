// Onboarding step 8: Connect Gmail (.scratch/bank-email/spec.md, onboarding; SPEC.md F1 and
// section 5, bank email). Optional. Shows a sample bank alert email, what bapp reads, and the
// supported banks before you connect. "Connect Gmail" opens Google's account picker and consent;
// once connected, the address crossfades in. Ticket 14 adds "Add another Gmail".
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { useHaptics } from '@/hooks/use-haptics';
import { useMailboxActions, useMailStatus } from '@/hooks/use-mail-fetch';
import { useOnboardingNav } from '@/hooks/use-onboarding';
import { fontFamily, useTheme } from '@/theme';

import { OnboardingFrame } from './frame';
import { AllowBlock, Card, CheckLine, goToStep, type AllowView } from './parts';

export function OnboardingGmail() {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const nav = useOnboardingNav('gmail');
  const status = useMailStatus();
  const mailboxes = useMailboxActions();

  const data = status.state.status === 'ready' ? status.state.data : null;
  const connectedAddress = data?.connectedAddress ?? null;
  // A disconnected mailbox fills the one slot, so this step says so and offers Reconnect instead of Connect.
  const reconnectId = data?.reconnectId ?? null;
  const view: AllowView =
    status.state.status === 'loading' ? 'loading' : status.state.status === 'error' ? 'error' : connectedAddress ? 'allowed' : reconnectId ? 'denied' : 'ask';
  const connecting = mailboxes.state.status === 'running';
  const failure = mailboxes.state.status === 'error' ? mailboxes.state.error.message : null;

  const next = () => {
    void haptics.impact('light');
    goToStep(nav.next);
  };
  const connect = () => {
    if (mailboxes.isRunning()) return;
    void haptics.impact('light');
    void (reconnectId ? mailboxes.reconnect(reconnectId) : mailboxes.connect());
  };
  const bold = { fontFamily: fontFamily.semiBold, color: colors.text };
  const banks = data?.supportedBanksText ?? null;
  const idleLabel = reconnectId ? 'Reconnect Gmail' : 'Connect Gmail';

  return (
    <OnboardingFrame
      step="gmail"
      title="Bank email for small payments"
      subtitle="Step 4 of 5. Banks may skip the SMS for UPI payments of ₹500 or less, but still email each one."
      cta={nav.cta}
      onNext={next}
      testID="onboarding-gmail-screen"
    >
      <Card testID="gmail-card">
        <View style={[styles.sample, { backgroundColor: colors.cardAlt }]} accessible accessibilityLabel="Example bank email: Rs 85 debited from account 4321 to ravi@okicici">
          <AppText variant="label" style={{ fontFamily: fontFamily.medium, color: colors.text }}>HDFC Bank InstaAlerts</AppText>
          <AppText variant="label" style={{ color: colors.textMuted }}>
            <AppText variant="label" style={bold}>Rs.85.00</AppText> has been debited from account <AppText variant="label" style={bold}>4321</AppText> to VPA <AppText variant="label" style={bold}>ravi@okicici</AppText>.
          </AppText>
        </View>
        <AllowBlock
          view={view}
          allowLabel={connecting ? 'Connecting…' : idleLabel}
          allowedLabel={connectedAddress ? `Connected: ${connectedAddress}` : 'Connected'}
          allowBusy={connecting}
          onAllow={connect}
          deniedText="Gmail disconnected. Reconnect so bapp can read bank alert emails again."
          onNotNow={() => {
            void haptics.selection();
            goToStep(nav.next);
          }}
          unavailableText="Gmail works in the Android app only."
          onRetry={status.retry}
          testID="gmail"
        />
        {failure ? (
          <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite" testID="gmail-connect-error">
            {failure}
          </AppText>
        ) : null}
      </Card>
      <Card notch>
        <CheckLine ok text="Read-only: bapp can't send, delete or change email" />
        <CheckLine ok text="Opens only alert emails from supported banks" />
        <CheckLine ok text="Keeps the amount, payee and time, never the email" />
        <CheckLine ok={false} text="Never your other email, and nothing leaves this phone" />
      </Card>
      {banks ? (
        <Card testID="gmail-supported-banks">
          <AppText variant="label" accessibilityRole="header" style={{ fontFamily: fontFamily.semiBold, color: colors.text }}>
            Supported banks
          </AppText>
          <AppText variant="label" style={{ color: colors.textMuted }}>
            {`${banks}. More banks arrive without an app update. If your bank isn't listed, its emails aren't supported yet.`}
          </AppText>
        </Card>
      ) : null}
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  sample: { borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, gap: 4 },
});
