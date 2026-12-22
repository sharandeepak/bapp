import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { Platform } from "react-native";

import { StartupError } from "@/components/startup-error";
import { useSetting } from "@/hooks/use-setting";
import { AppProvider } from "@/providers/app-provider";
import { AppLifecycle } from "@/screens/app-lifecycle";
import { motion, radii, SHEET_FULL, ThemeProvider, useTheme, useThemeFonts } from "@/theme";

SplashScreen.preventAutoHideAsync();

// Home sits under any screen opened by a deep link on a cold start, so `bapp://quick-add` opens
// as a sheet over Home and closing it lands there. Before onboarding, Home is guarded and
// redirects to /onboarding as before.
export const unstable_settings = { anchor: "(tabs)" };

export default function RootLayout() {
  const fontsReady = useThemeFonts();
  // The splash stays up until fonts load. AppProvider hides it once migrations finish.
  if (!fontsReady) return null;
  return (
    <AppProvider>
      <ThemeProvider>
        <RootStack />
      </ThemeProvider>
    </AppProvider>
  );
}

function RootStack() {
  const { state } = useSetting("onboardedAt");
  const { reduceMotion } = useTheme();

  if (state.status === "loading") return null;
  if (state.status === "error")
    return <StartupError message={state.error.message} />;

  // Until onboarding sets `onboardedAt`, only the onboarding routes exist, so every
  // other URL lands on /onboarding/welcome.
  const onboarded = state.data !== null;
  const sheet = {
    presentation: "formSheet" as const,
    sheetAllowedDetents: [0.6, 1],
    sheetGrabberVisible: true,
    sheetCornerRadius: radii.sheet,
  };

  // The Subscriptions sheets draw their own handle. Add holds the service list and then the form, and
  // an open sheet cannot change its heights on Android, so it opens as tall as the form is drawn. Web
  // has no native sheet, so there the screen draws the scrim and the panel over the screen under it.
  const subscriptionSheet = (height: number) =>
    Platform.OS === "web"
      ? { presentation: "transparentModal" as const, animation: "none" as const }
      : { ...sheet, sheetAllowedDetents: [height], sheetGrabberVisible: false };

  return (
    <>
      {onboarded && <AppLifecycle />}
      <Stack
        screenOptions={{
          headerShown: false,
          animation: reduceMotion ? "fade" : "ios_from_right",
          // iOS only: the fade runs as the 160 ms Reduce Motion crossfade.
          animationDuration: motion.duration.reducedFade,
          // Edge back swipe. No full-screen swipe: on iOS 18 and below it swaps the native
          // push (previous screen shifts back and dims) for `simple_push`.
          gestureEnabled: true,
        }}
      >
        <Stack.Protected guard={!onboarded}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={onboarded}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="scan"
            // A full-screen push that slides up and swipes down to close (SPEC.md section 9).
            // `fullScreenModal` would ignore the vertical swipe: iOS full-screen modals have no
            // interactive dismiss.
            options={{
              animation: reduceMotion ? "fade" : "slide_from_bottom",
              animationDuration: reduceMotion
                ? motion.duration.reducedFade
                : motion.duration.emphasis,
              gestureDirection: "vertical",
            }}
          />
          <Stack.Screen name="pay" />
          <Stack.Screen name="wallet/[id]/index" />
          <Stack.Screen name="wallet/[id]/edit" />
          <Stack.Screen name="wallet/new" />
          <Stack.Screen name="entry/[id]" options={sheet} />
          <Stack.Screen name="expense/new" options={sheet} />
          <Stack.Screen name="subscription/[id]/index" />
          <Stack.Screen name="subscription/[id]/edit" options={subscriptionSheet(SHEET_FULL)} />
          <Stack.Screen name="subscription/new" options={subscriptionSheet(SHEET_FULL)} />
          <Stack.Screen name="subscription/calendar" options={subscriptionSheet(0.72)} />
          <Stack.Screen name="settings/index" />
          <Stack.Screen name="settings/reminders" />
          <Stack.Screen name="settings/wallets" />
          <Stack.Screen name="settings/archived" />
          <Stack.Screen name="settings/upi-apps" />
          <Stack.Screen name="settings/payment-detection" />
          <Stack.Screen name="settings/tracked-accounts" />
          <Stack.Screen name="settings/background-checks" />
          <Stack.Screen name="settings/category-check" />
          <Stack.Screen name="quick-add" options={sheet} />
        </Stack.Protected>
      </Stack>
    </>
  );
}
