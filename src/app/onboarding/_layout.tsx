import { Stack } from 'expo-router';

import { OnboardingProvider } from '@/hooks/use-onboarding';
import { motion, useTheme } from '@/theme';

export const unstable_settings = { initialRouteName: 'welcome' };

export default function OnboardingLayout() {
  const { reduceMotion } = useTheme();
  return (
    // Holds the answers across the four steps until Finish saves them.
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
        <Stack.Screen name="permissions" />
      </Stack>
    </OnboardingProvider>
  );
}
