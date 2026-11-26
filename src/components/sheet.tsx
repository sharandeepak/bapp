// Bottom sheet from the design system ("Bottom sheet"): the @expo/ui universal BottomSheet
// (native sheet on iOS and Android, a dialog on web) in the sheet colour, with the design's
// grab handle (40 x 5, hairline) and a blurred scrim (6 px blur under the scrim colour) that
// fades in behind it. Render it as the last child of the screen root so the scrim covers the
// screen. The sheet springs up and drags to dismiss natively.
import { BottomSheet, Host, type SnapPoint } from '@expo/ui';
import { BlurView } from 'expo-blur';
import { type ReactNode, useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { motion, useTheme } from '@/theme';

type Props = {
  isPresented: boolean;
  onDismiss: () => void;
  title?: string;
  subtitle?: string;
  /** Omit to size to the content. */
  snapPoints?: SnapPoint[];
  children: ReactNode;
  testID?: string;
};

/** expo-blur maps intensity to blur radius at 0.2 px per step on web: 30 is the design's 6 px. */
const BLUR_INTENSITY = 30;
const HANDLE_W = 40;
const HANDLE_H = 5;

export function Sheet({ isPresented, onDismiss, title, subtitle, snapPoints, children, testID }: Props) {
  const { colors, type, spacing, scheme } = useTheme();
  return (
    <>
      <Scrim visible={isPresented} />
      <Host style={styles.host} colorScheme={scheme}>
        <BottomSheet
          isPresented={isPresented}
          onDismiss={onDismiss}
          snapPoints={snapPoints}
          showDragIndicator={false}
          contentPadding={0}
          containerColor={colors.sheet}
          // The blurred scrim below replaces the Android sheet's own dim.
          scrimColor="transparent"
          testID={testID}
        >
          <View style={[styles.content, { paddingHorizontal: spacing.gutter }]}>
            <View accessibilityElementsHidden importantForAccessibility="no" style={[styles.handle, { backgroundColor: colors.hairline }]} />
            {title ? (
              <View style={styles.titles}>
                <Text accessibilityRole="header" style={[type.screenTitle, { color: colors.text }]}>
                  {title}
                </Text>
                {subtitle ? <Text style={[type.label, { color: colors.textMuted }]}>{subtitle}</Text> : null}
              </View>
            ) : null}
            {children}
          </View>
        </BottomSheet>
      </Host>
    </>
  );
}

/**
 * The blurred scrim. Web's sheet dialog draws its own dim over this, so on web only the blur
 * shows from here. Fades on the standard duration, or the 160 ms fade with Reduce Motion.
 * It mounts when the sheet opens and unmounts after the fade out, so a closed sheet keeps no
 * full-screen blur layer alive.
 */
function Scrim({ visible }: { visible: boolean }) {
  const { colors, reduceMotion } = useTheme();
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  const opacity = useSharedValue(0);

  useEffect(() => {
    if (!mounted) return;
    const timing = reduceMotion ? motion.reducedFade : { duration: motion.duration.standard, easing: motion.easing.standard };
    opacity.set(
      withTiming(visible ? 1 : 0, timing, (finished) => {
        if (finished && !visible) scheduleOnRN(setMounted, false);
      }),
    );
  }, [visible, mounted, reduceMotion, opacity]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  if (!mounted) return null;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <BlurView intensity={BLUR_INTENSITY} style={StyleSheet.absoluteFill} />
      {Platform.OS === 'web' ? null : <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, bottom: 0, width: 1, height: 1 },
  content: { paddingTop: 10, paddingBottom: 24, gap: 16 },
  handle: { alignSelf: 'center', width: HANDLE_W, height: HANDLE_H, borderRadius: HANDLE_H / 2, marginBottom: 4 },
  titles: { gap: 2 },
});
