// `pay-opening` (SPEC.md section 4 step 4), only for an app that cannot take the amount: "Scan the
// QR again in Paytm and pay ₹200" over the blurred Pay screen for about a second, then the hook opens
// the app. GPay, CRED and BHIM open at once with no overlay. When any app cannot open, the same
// overlay says "Open GPay yourself and scan the QR" and offers the way back Home; the pending
// hold is already saved, so the SMS matcher can still confirm it.
import { BlurView } from 'expo-blur';
import { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { PrimaryPill } from '@/components/button';
import { displayINR } from '@/components/format';
import { UpiAppLogo } from '@/components/upi-app';
import type { PayView } from '@/hooks/use-pay';
import { motion, tint, useContentColumn, useTheme } from '@/theme';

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
  const column = useContentColumn();
  const { phase, app, appName } = view;
  const message = overlayMessage(view);
  // TalkBack does not read a live region that mounts with its text already in it.
  useEffect(() => {
    if (message !== null) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  if (message === null) return null;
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
      <View style={[column, styles.body]}>
        {app ? <PulsingLogo app={appDisplay(app, appName)} pulse={waiting && !reduceMotion} /> : null}
        <AppText variant="body" accessibilityRole="alert" style={[styles.centre, { color: colors.text }]} testID="pay-opening-text">
          {message}
        </AppText>
        {waiting ? null : (
          <>
            <AppText variant="label" style={[styles.centre, { color: colors.textDetail }]}>
              We&apos;ll mark it paid when the bank SMS arrives.
            </AppText>
            <PrimaryPill label="Back to Home" onPress={onDone} style={styles.stretch} testID="pay-done" />
          </>
        )}
      </View>
    </Animated.View>
  );
}

/** True while the overlay covers the screen. `accessibilityViewIsModal` is iOS only, so Pay hides what is behind it. */
export const isOverlayShown = (view: PayView): boolean => overlayMessage(view) !== null;

/** Null while no overlay shows. */
function overlayMessage({ phase, amount, appName }: PayView): string | null {
  if (phase.name === 'open-failed') return phase.message;
  if (phase.name !== 'opening' || phase.fillsAmount) return null;
  if (!appName) return 'Opening your UPI app';
  const rupees = amount.value === null ? '' : displayINR(amount.value);
  return phase.prefill ? `Opening ${appName}. Enter ${rupees} there.` : `Scan the QR again in ${appName} and pay ${rupees}`;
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
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 },
  logo: { borderRadius: LOGO / 2 },
  centre: { textAlign: 'center' },
  stretch: { alignSelf: 'stretch', marginTop: 4 },
});
