// `pay-opening` (SPEC.md section 4 step 4.3): "Opening CRED with ₹200 filled in" (Prefilled) or
// "Scan the QR in GPay and pay ₹200" (Scan again) over the blurred Pay screen for about a second while
// the hook opens the app. When the app cannot open, the same
// overlay says "Open GPay yourself and scan the QR" and offers the way back Home; the pending
// hold is already saved, so the SMS matcher can still confirm it.
import { BlurView } from 'expo-blur';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { PrimaryPill } from '@/components/button';
import { displayINR } from '@/components/format';
import { UpiAppLogo } from '@/components/upi-app';
import type { PayView } from '@/hooks/use-pay';
import { motion, tint, useLayout, useTheme } from '@/theme';

import { appDisplay } from './upi-app-display';

const LOGO = 104;
const PULSE_SCALE = 1.05;
const PULSE_MS = 1200;
const CANVAS_TINT = 0.84;
/** expo-blur intensity for the design's 16 px blur (0.2 px per step on web). */
const BLUR = 80;

type Props = { view: PayView; onDone: () => void };

export function OpeningOverlay({ view, onDone }: Props) {
  const { colors, reduceMotion } = useTheme();
  const { gutter, contentMaxWidth } = useLayout();
  const { phase } = view;
  const visible = phase.name === 'opening' || phase.name === 'open-failed' || (phase.name === 'shared' && !phase.shared);
  if (!visible) return null;

  const appName = phase.name === 'opening' ? phase.appName : view.appName;
  const app = phase.name === 'opening' ? phase.app : view.app;
  const message =
    phase.name === 'opening'
      ? phase.prefill
        ? phase.fillsAmount
          ? `Opening ${appName ?? 'your UPI app'} with ${displayINR(phase.prefill.amount)} filled in`
          : `Opening ${appName ?? 'your UPI app'}. Enter ${displayINR(phase.prefill.amount)} there.`
        : appName
          ? view.amount.value !== null
            ? `Scan the QR in ${appName} and pay ${displayINR(view.amount.value)}`
            : `Scan the QR in ${appName}`
          : 'Opening your UPI app'
      : phase.name === 'open-failed'
        ? phase.message
        : `Open ${appName ?? 'your UPI app'} yourself and scan the QR`;
  const walletName = view.wallets.find((w) => w.id === view.selectedWalletId)?.name;
  const waiting = phase.name === 'opening';

  return (
    <Animated.View
      entering={FadeIn.duration(reduceMotion ? motion.duration.reducedFade : motion.duration.micro)}
      accessibilityViewIsModal
      testID="pay-opening"
      style={[StyleSheet.absoluteFill, styles.layer]}
    >
      <BlurView intensity={BLUR} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint(colors.canvas, CANVAS_TINT) }]} />
      <View style={[styles.body, { maxWidth: contentMaxWidth ?? undefined, paddingHorizontal: gutter }]}>
        {app ? <PulsingLogo app={appDisplay(app, appName)} pulse={waiting && !reduceMotion} /> : null}
        <AppText variant="body" accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.centre, { color: colors.text }]} testID="pay-opening-text">
          {message}
        </AppText>
        {view.rememberFailed && walletName ? (
          <AppText variant="label" style={[styles.centre, { color: colors.textMuted }]}>
            Couldn&apos;t remember {walletName} for this merchant.
          </AppText>
        ) : null}
        {waiting ? null : (
          <>
            <AppText variant="label" style={[styles.centre, { color: colors.textMuted }]}>
              We&apos;ll mark it paid when the bank SMS arrives.
            </AppText>
            <PrimaryPill label="Back to Home" onPress={onDone} style={styles.stretch} testID="pay-done" />
          </>
        )}
      </View>
    </Animated.View>
  );
}

function PulsingLogo({ app, pulse }: { app: ReturnType<typeof appDisplay>; pulse: boolean }) {
  const { shadows } = useTheme();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!pulse) {
      cancelAnimation(scale);
      scale.set(1);
      return;
    }
    const half = { duration: PULSE_MS / 2, easing: motion.easing.standard };
    scale.set(withRepeat(withSequence(withTiming(PULSE_SCALE, half), withTiming(1, half)), -1));
    return () => cancelAnimation(scale);
  }, [pulse, scale]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Animated.View style={[styles.logo, shadows.floating, style]}>
      <UpiAppLogo app={app} size={LOGO} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { zIndex: 50 },
  body: { flex: 1, width: '100%', alignSelf: 'center', alignItems: 'center', justifyContent: 'center', gap: 20 },
  logo: { borderRadius: LOGO / 2 },
  centre: { textAlign: 'center' },
  stretch: { alignSelf: 'stretch', marginTop: 4 },
});
