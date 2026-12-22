import { Stack } from 'expo-router';

import { OnboardingProvider } from '@/hooks/use-onboarding';
import { NOTIFICATION_READING } from '@/lib/features';
import { motion, useTheme } from '@/theme';

export const unstable_settings = { anchor: 'welcome' };

export default function OnboardingLayout() {
  const { reduceMotion } = useTheme();
  return (
    // Holds the answers across the steps until "Go to Home" saves them.
    <OnboardingProvider>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: reduceMotion ? 'fade' : 'ios_from_right',
          // iOS only: the fade runs as the 160 ms Reduce Motion crossfade.
          animationDuration: motion.duration.reducedFade,
          // Edge back swipe. No full-screen swipe: on iOS 18 and below it swaps the native
          // push (previous screen shifts back and dims) for `simple_push`.
          gestureEnabled: true,
        }}
      >
        <Stack.Screen name="welcome" />
        <Stack.Screen name="wallets" />
        <Stack.Screen name="upi-apps" />
        <Stack.Screen name="how-it-works" />
        {/* Off (SPEC.md D25): a link to one of these lands on Welcome. */}
        <Stack.Protected guard={NOTIFICATION_READING}>
          <Stack.Screen name="notifications" />
          <Stack.Screen name="notifications-help" />
          <Stack.Screen name="upi-notifications" />
        </Stack.Protected>
        <Stack.Screen name="sms" />
        <Stack.Screen name="spending" />
        <Stack.Screen name="gmail" />
        <Stack.Screen name="wallet-card" />
        <Stack.Screen name="done" />
      </Stack>
    </OnboardingProvider>
  );
}
