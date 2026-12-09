// Onboarding step 8, design `onb-8`: the wallet card over your UPI app (SPEC.md F1 step 8,
// section 10). "Allow display over apps" opens the Android page; on return "Allowed" crossfades in.
import { StyleSheet, Text, View } from 'react-native';

import { CheckIcon } from '@/components/icons';
import { permissionCardView } from '@/hooks/use-camera-permission';
import { useHaptics } from '@/hooks/use-haptics';
import { useOnboardingNav, useWalletCardStep } from '@/hooks/use-onboarding';
import { fontFamily, tint, tintAlpha, useTheme } from '@/theme';

import { OnboardingFrame } from './frame';
import { AllowBlock, Card, CheckLine, goToStep } from './parts';

export function OnboardingWalletCard() {
  const { colors, type, radii, shadows } = useTheme();
  const haptics = useHaptics();
  const nav = useOnboardingNav('wallet-card');
  const overlay = useWalletCardStep();

  const next = () => {
    void haptics.impact('light');
    goToStep(nav.next);
  };

  const view = overlay.state.status === 'ready' ? permissionCardView(overlay.state.data) : overlay.state.status;

  return (
    <OnboardingFrame
      step="wallet-card"
      title="Ask me which wallet"
      subtitle="Step 4 of 4. Pay a new shop and a small card shows over your UPI app."
      cta={nav.cta}
      onNext={next}
      footerNote={
        overlay.openerState.status === 'error' ? (
          <Text style={[type.label, styles.center, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
            {"Couldn't open Android settings. Allow it later in Settings > Payment detection."}
          </Text>
        ) : null
      }
      testID="onboarding-wallet-card-screen"
    >
      <Card testID="wallet-card-card">
        <View style={[styles.preview, { backgroundColor: colors.cardAlt, borderRadius: radii.tile }]} accessible accessibilityRole="image" accessibilityLabel="Preview of the wallet card over a UPI app">
          <View style={styles.done}>
            <View style={[styles.check, { backgroundColor: tint(colors.success, tintAlpha.successTag) }]}>
              <CheckIcon color={colors.successInk} size={18} />
            </View>
            <Text style={[type.label, { color: colors.textMuted }]}>Payment done in GPay</Text>
          </View>
          <View style={[styles.sheet, { backgroundColor: colors.sheet, borderRadius: radii.tile }, shadows.floating]}>
            <View>
              <Text style={[type.body, { fontFamily: fontFamily.medium, color: colors.text }]}>₹120 paid to Sharma Tea Stall</Text>
              <Text style={[type.label, { color: colors.textMuted }]}>Add to which wallet?</Text>
            </View>
            <View style={styles.chips}>
              {['🍜 Food', '🛒 Groceries'].map((chip) => (
                <View key={chip} style={[styles.chip, { backgroundColor: colors.cardAlt, borderRadius: radii.pill }]}>
                  <Text style={[type.label, { fontFamily: fontFamily.medium, color: colors.text }]}>{chip}</Text>
                </View>
              ))}
              <View style={styles.chip}>
                <Text style={[type.label, { fontFamily: fontFamily.medium, color: colors.ink }]}>Skip</Text>
              </View>
            </View>
          </View>
        </View>
        <AllowBlock
          view={view}
          allowLabel="Allow display over apps"
          onAllow={overlay.open}
          onNotNow={() => {
            void haptics.selection();
            goToStep(nav.next);
          }}
          unavailableText="The wallet card works in the Android app only."
          onRetry={overlay.retry}
          testID="overlay"
        />
      </Card>
      <Card notch>
        <CheckLine ok text="Shops you paid before go in on their own" />
        <CheckLine ok text="Your pick is remembered for that shop" />
      </Card>
      <Text style={[type.label, styles.inset, { color: colors.textMuted }]}>On Xiaomi, Oppo or Vivo, also turn on Autostart and pop-up windows for bapp.</Text>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  preview: { height: 180, overflow: 'hidden', position: 'relative' },
  done: { position: 'absolute', left: 0, right: 0, top: 18, alignItems: 'center', gap: 6 },
  check: { width: 36, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  sheet: { position: 'absolute', left: 10, right: 10, bottom: 10, paddingVertical: 12, paddingHorizontal: 14, gap: 8 },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { height: 32, paddingHorizontal: 12, justifyContent: 'center' },
  center: { textAlign: 'center' },
  inset: { paddingHorizontal: 4 },
});
