// Bottom sheet from the design system ("Bottom sheet"): the @expo/ui universal BottomSheet
// (native sheet on iOS and Android, a dialog on web) in the sheet colour, with the design's
// grab handle (40 x 5, hairline) and a blurred scrim (6 px blur under the scrim colour) that
// fades in behind it. Render it as the last child of the screen root so the scrim covers the
// screen. The sheet springs up and drags to dismiss natively.
import { BottomSheet, Host, RNHostView, type SnapPoint } from '@expo/ui';
import { BlurView } from 'expo-blur';
import { type ReactNode, useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { AppText } from '@/components/app-text';
import { motion, useLayout, useTheme } from '@/theme';

type Props = {
  isPresented: boolean;
  onDismiss: () => void;
  title?: string;
  subtitle?: string;
  /** Omit to size to the content. */
  snapPoints?: SnapPoint[];
  /** The Subscriptions sheets: 14 between parts and more room under the last one. The body draws its own title. */
  large?: boolean;
  children: ReactNode;
  testID?: string;
};

/** expo-blur maps intensity to blur radius at 0.2 px per step on web: 30 is the design's 6 px. */
const BLUR_INTENSITY = 30;
const HANDLE_W = 40;
const HANDLE_H = 5;
/** Material 3 caps a modal bottom sheet at 640 dp wide, so hosted content stops there too. */
const ANDROID_SHEET_MAX_W = 640;
/**
 * Native sheets size to the hosted view in both axes, so it takes an explicit width. Web's dialog
 * sets the width itself: there the hosted view fills it and only the height follows the content
 * (`matchContents: true` would make it `fit-content` wide and shrink grids and pills).
 */
const MATCH_CONTENTS = Platform.OS === 'web' ? { vertical: true } : true;

export function Sheet({ isPresented, onDismiss, title, subtitle, snapPoints, large, children, testID }: Props) {
  const { colors, scheme } = useTheme();
  const { gutter, windowWidth } = useLayout();
  const hostedWidth = Platform.OS === 'web' ? undefined : Platform.OS === 'android' ? Math.min(windowWidth, ANDROID_SHEET_MAX_W) : windowWidth;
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
          {/* The sheet body is Compose on Android and SwiftUI on iOS. React Native views inside it
              render only through RNHostView; without it the sheet opens empty. matchContents sizes
              the native sheet to this view, which takes the window width explicitly. */}
          <RNHostView matchContents={MATCH_CONTENTS}>
            <View style={[styles.content, large && styles.largeContent, { width: hostedWidth, paddingHorizontal: gutter }]}>
              <View accessibilityElementsHidden importantForAccessibility="no" style={[styles.handle, { backgroundColor: colors.hairline }]} />
              {title ? (
                <View style={styles.titles}>
                  <AppText variant="screenTitle" accessibilityRole="header" style={{ color: colors.text }}>
                    {title}
                  </AppText>
                  {subtitle ? (
                    <AppText variant="label" style={{ color: colors.textMuted }}>
                      {subtitle}
                    </AppText>
                  ) : null}
                </View>
              ) : null}
              {children}
            </View>
          </RNHostView>
        </BottomSheet>
      </Host>
    </>
  );
}

/**
 * How often a sheet has opened. Use it as the `key` of a sheet body that holds input: web keeps the
 * body of a closed sheet, so the last input and error would show again.
 */
export function useOpenings(isPresented: boolean): number {
  const [seen, setSeen] = useState({ open: isPresented, count: 0 });
  if (seen.open !== isPresented) setSeen({ open: isPresented, count: seen.count + (isPresented ? 1 : 0) });
  return seen.count;
}

/** Share of the window a scrolling body may fill, which leaves room for the title and one pill. */
const SCROLL_SHARE = 0.5;

/**
 * The part of a tall sheet that scrolls on a short window or with large text. Put the closing pill
 * after it, so the pill always shows. A native sheet cannot scroll its content by itself.
 */
export function SheetScroll({ share = SCROLL_SHARE, children }: { /** More for a sheet with no pill under it. */ share?: number; children: ReactNode }) {
  const { height } = useWindowDimensions();
  return (
    <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={[styles.scroll, { maxHeight: height * share }]} contentContainerStyle={styles.scrollContent}>
      {children}
    </ScrollView>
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
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, style]}>
      <BlurView intensity={BLUR_INTENSITY} style={StyleSheet.absoluteFill} />
      {Platform.OS === 'web' ? null : <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, bottom: 0, width: 1, height: 1 },
  content: { paddingTop: 10, paddingBottom: 24, gap: 16 },
  // Over a StickyHeader, which stacks at 1, and under a toast.
  scrim: { zIndex: 2 },
  largeContent: { paddingBottom: 34, gap: 14 },
  handle: { alignSelf: 'center', width: HANDLE_W, height: HANDLE_H, borderRadius: HANDLE_H / 2, marginBottom: 4 },
  titles: { gap: 2 },
  scroll: { flexGrow: 0 },
  scrollContent: { gap: 14 },
});
