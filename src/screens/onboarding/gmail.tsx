// Onboarding step 8: Connect Gmail (.scratch/bank-email/spec.md, onboarding; SPEC.md F1 and
// section 5, bank email). Optional. Shows a sample bank alert email, what bapp reads, and the
// supported banks before you connect. "Connect Gmail" opens Google's account picker and consent;
// once connected, the address crossfades in. While one more mailbox fits (up to two), "Add Gmail
// account" connects a second account; a disconnected one is offered Reconnect instead. Once one is
// connected, the optional "Faster email detection" card follows (ticket 17).
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { TextLink } from '@/components/button';
import { useHaptics } from '@/hooks/use-haptics';
import { useMailboxActions, useMailStatus } from '@/hooks/use-mail-fetch';
import { useOnboardingNav } from '@/hooks/use-onboarding';
import { fontFamily, useTheme } from '@/theme';

import { FasterEmailCard } from '../payment-detection/faster-email';
import { OnboardingFrame } from './frame';
import { AllowBlock, Card, CheckLine, goToStep, useCrossfadeIn, type AllowView } from './parts';

export function OnboardingGmail() {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const nav = useOnboardingNav('gmail');
  const status = useMailStatus();
  const mailboxes = useMailboxActions();
  const fadeIn = useCrossfadeIn();

  const data = status.state.status === 'ready' ? status.state.data : null;
  const connectedText = data?.connectedText ?? null;
  // A disconnected mailbox is offered Reconnect before another account is added.
  const reconnectId = data?.reconnectId ?? null;
  const view: AllowView =
    status.state.status === 'loading' ? 'loading' : status.state.status === 'error' ? 'error' : connectedText ? 'allowed' : reconnectId ? 'denied' : 'ask';
  // Once one is connected: Reconnect the disconnected one, else "Add Gmail account" while one more fits.
  const second = view === 'allowed' ? (data?.addAnotherLabel ?? null) : null;
  const reconnectAddress = data?.reconnectAddress ?? null;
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
          allowedLabel={connectedText ?? 'Connected'}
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
        {second ? (
          <Animated.View entering={fadeIn} style={styles.center}>
            {reconnectAddress ? (
              <AppText variant="label" style={{ color: colors.warningInk }} testID="gmail-disconnected-address">{`${reconnectAddress} disconnected`}</AppText>
            ) : null}
            <TextLink
              label={connecting ? 'Connecting…' : second}
              disabled={connecting}
              onPress={connect}
              accessibilityLabel={reconnectAddress && !connecting ? `Reconnect ${reconnectAddress}` : undefined}
              testID="gmail-add-another"
            />
          </Animated.View>
        ) : null}
        {failure ? (
          <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite" testID="gmail-connect-error">
            {failure}
          </AppText>
        ) : null}
      </Card>
      {/* Only with a mailbox connected, so a failed read never shows an error before you connect. */}
      {view === 'allowed' ? <FasterEmailCard /> : null}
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
  center: { alignItems: 'center', gap: 4 },
});
