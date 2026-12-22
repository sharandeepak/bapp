// The frame of the Subscriptions form sheets: a handle over one scrolling column. A drag or a tap on
// the handle closes the sheet, and so does Back. Pickers go in `overlay`, beside the column, so their
// scrim covers the whole screen.
import { BlurView } from 'expo-blur';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radii, useContentColumn, useTheme } from '@/theme';

export const closeSheet = () => (router.canGoBack() ? router.back() : router.replace('/subscriptions'));

/**
 * Leaves this screen once. A save can end after Close or Back, and a tap can land while the screen
 * is closing: a second step back would close the screen under it.
 */
export function useLeaveOnce(): (go?: () => void) => void {
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  return (go = closeSheet) => {
    if (left.current) return;
    left.current = true;
    go();
  };
}

type Props = {
  testID: string;
  children: ReactNode;
  overlay?: ReactNode;
  /** For a sheet that also closes itself: both must share one `useLeaveOnce`. */
  onClose?: () => void;
};

export function SheetScreen({ children, overlay, onClose, testID }: Props) {
  const { colors } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const leave = useLeaveOnce();
  const close = onClose ?? (() => leave());
  return (
    <View testID={testID} style={styles.fill}>
      {WEB ? (
        <Pressable accessibilityElementsHidden importantForAccessibility="no" tabIndex={-1} onPress={close} style={StyleSheet.absoluteFill}>
          <BlurView intensity={BLUR_INTENSITY} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
        </Pressable>
      ) : null}
      <View style={[WEB ? styles.webSheet : styles.fill, { backgroundColor: colors.sheet }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} hitSlop={HANDLE_SLOP} testID="sheet-close" style={styles.handleArea}>
          <View style={[styles.handle, { backgroundColor: colors.hairline }]} />
        </Pressable>
        {/* nestedScrollEnabled: Android's sheet grows before the column scrolls, and a drag down scrolls back up before it closes the sheet. */}
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={[column, { paddingBottom: Math.max(insets.bottom + BOTTOM_INSET, BOTTOM) }]}>
          {children}
        </ScrollView>
      </View>
      {overlay}
    </View>
  );
}

const WEB = Platform.OS === 'web';
/** The design's 6 px blur, as in `components/sheet.tsx`. */
const BLUR_INTENSITY = 30;
/** The space under the last button, and how far it stays from Android's navigation bar. */
const BOTTOM = 34;
const BOTTOM_INSET = 12;
/** The strip with the handle is 35 high at the top edge of the sheet, so its target grows down to 44. */
const HANDLE_SLOP = { bottom: 9 };

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // Android draws the sheet itself: its corners, its dim and the drag. Web has none of these.
  webSheet: { marginTop: 'auto', maxHeight: '93.6%', borderTopLeftRadius: radii.sheet, borderTopRightRadius: radii.sheet },
  // Above the column, which would take the touches under the strip.
  handleArea: { zIndex: 1, alignSelf: 'center', width: 120, paddingTop: 10, paddingBottom: 20, alignItems: 'center' },
  handle: { width: 40, height: 5, borderRadius: 3 },
  scroll: { flexGrow: 0, flexShrink: 1 },
});
