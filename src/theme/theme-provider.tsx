// Resolves the `theme` setting against the system scheme and exposes the tokens through
// `useTheme()`. Must sit inside <AppProvider>, because it reads the setting through a hook.
import { DarkTheme, DefaultTheme, ThemeProvider as NavigationThemeProvider, type Theme as NavigationTheme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useSetting } from '@/hooks/use-setting';

import { darkColors, lightColors } from './colors';
import { darkShadows, lightShadows, radii, size, space, spacing } from './layout';
import { duration, easing } from './motion';
import { type ColorScheme, type Theme, ThemeContext } from './theme-context';
import { fontFamily, type } from './typography';
import { useReduceMotion } from './use-reduce-motion';

type Props = { children: ReactNode };

export function ThemeProvider({ children }: Props) {
  const system = useColorScheme();
  const { state } = useSetting('theme');
  const reduceMotion = useReduceMotion();

  // Until the setting loads (or if it fails), follow the system scheme.
  const preference = state.status === 'ready' ? state.value : 'system';
  const scheme: ColorScheme = preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;
  const colors = scheme === 'dark' ? darkColors : lightColors;

  const theme: Theme = {
    scheme,
    preference,
    colors,
    shadows: scheme === 'dark' ? darkShadows : lightShadows,
    type,
    space,
    spacing,
    size,
    radii,
    reduceMotion,
  };

  return (
    <ThemeContext value={theme}>
      <NavigationThemeProvider value={navigationTheme(theme)}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <View style={[styles.fill, { backgroundColor: colors.canvas }]}>
          {children}
          <ThemeCrossfade canvas={colors.canvas} fadeMs={reduceMotion ? duration.reducedFade : duration.themeFade} />
        </View>
      </NavigationThemeProvider>
    </ThemeContext>
  );
}

/** Maps the tokens onto React Navigation's theme so stack and tab backgrounds match the canvas. */
function navigationTheme({ scheme, colors }: Theme): NavigationTheme {
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return {
    ...base,
    dark: scheme === 'dark',
    colors: {
      ...base.colors,
      primary: colors.ink,
      background: colors.canvas,
      card: colors.card,
      text: colors.text,
      border: colors.hairline,
      notification: colors.danger,
    },
    fonts: {
      regular: { fontFamily: fontFamily.regular, fontWeight: 'normal' },
      medium: { fontFamily: fontFamily.medium, fontWeight: 'normal' },
      bold: { fontFamily: fontFamily.semiBold, fontWeight: 'normal' },
      heavy: { fontFamily: fontFamily.semiBold, fontWeight: 'normal' },
    },
  };
}

/**
 * Theme change crossfade. When the canvas changes, a layer in the old canvas colour covers
 * the app and fades out over the new theme. Renders nothing visible until the first change.
 */
function ThemeCrossfade({ canvas, fadeMs }: { canvas: string; fadeMs: number }) {
  const [shown, setShown] = useState(canvas);
  const [fade, setFade] = useState<{ from: string; id: number } | null>(null);

  // Adjust state during render when the canvas changes (React's "previous value" pattern).
  if (shown !== canvas) {
    setShown(canvas);
    setFade({ from: shown, id: (fade?.id ?? 0) + 1 });
  }

  if (!fade) return null;
  // A new key per change mounts the layer at full opacity in the same commit as the new
  // theme, so no frame shows the new theme uncovered before the fade starts.
  return <FadeLayer key={fade.id} color={fade.from} fadeMs={fadeMs} />;
}

function FadeLayer({ color, fadeMs }: { color: string; fadeMs: number }) {
  const opacity = useSharedValue(1);

  useEffect(() => {
    // The theme fade is already a crossfade, so it runs with Reduce Motion on as well.
    opacity.set(withTiming(0, { duration: fadeMs, easing: easing.standard, reduceMotion: ReduceMotion.Never }));
  }, [fadeMs, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return <Animated.View style={[StyleSheet.absoluteFill, styles.passThrough, { backgroundColor: color }, animatedStyle]} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  passThrough: { pointerEvents: 'none' },
});
