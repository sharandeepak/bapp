// Toast from the design system: an ink pill that slides down from the top, with a success
// check, or an alert on a warning or danger circle, in a 32 circle, and leaves after 2.5 s. Reduce Motion swaps the
// slide for the 160 ms fade. Render it as the last child of the screen root.
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { fixedWhite } from '@/components/format';
import { AlertIcon, CheckIcon } from '@/components/icons';
import { fontFamily, motion, useLayout, useTheme } from '@/theme';

export type ToastMessage = {
  /** A new id shows a new toast, even with the same text. */
  id: string | number;
  text: string;
  /** `warning` is for an action that ran but was held back, such as a paused bank email fetch. */
  kind: 'success' | 'warning' | 'error';
};

type Props = {
  toast: ToastMessage | null;
  /** Called 2.5 s after a toast appears. Set `toast` to null to slide it out. */
  onHide: () => void;
  testID?: string;
};

const ICON = 32;
const TOP_GAP = 8;

/** Off-screen start: the pill height plus its top gap, as the design's translateY(-160%). */
const HIDDEN_Y = -80;

export function Toast({ toast, onHide, testID }: Props) {
  const { top } = useSafeAreaInsets();
  const { columnInset } = useLayout();
  // The pill stays mounted while it slides out after `toast` turns null.
  const [current, setCurrent] = useState<ToastMessage | null>(toast);
  const [leaving, setLeaving] = useState(false);
  if (toast && toast.id !== current?.id) {
    setCurrent(toast);
    setLeaving(false);
  } else if (!toast && current && !leaving) {
    setLeaving(true);
  }

  return (
    <View pointerEvents="box-none" style={[styles.layer, { top: top + TOP_GAP, left: columnInset, right: columnInset }]}>
      {current ? (
        <ToastPill
          key={current.id}
          toast={current}
          leaving={leaving}
          onHide={onHide}
          onExited={() => {
            setCurrent(null);
            setLeaving(false);
          }}
          testID={testID}
        />
      ) : null}
    </View>
  );
}

type PillProps = { toast: ToastMessage; leaving: boolean; onHide: () => void; onExited: () => void; testID?: string };

function ToastPill({ toast, leaving, onHide, onExited, testID }: PillProps) {
  const { colors, radii, shadows, reduceMotion } = useTheme();
  const y = useSharedValue(reduceMotion ? 0 : HIDDEN_Y);
  const opacity = useSharedValue(reduceMotion ? 0 : 1);

  useEffect(() => {
    const timer = setTimeout(onHide, motion.duration.toast);
    return () => clearTimeout(timer);
    // One timer per toast: a new `onHide` identity must not restart the 2.5 s.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast.id]);

  useEffect(() => {
    const exited = () => onExited();
    if (reduceMotion) {
      opacity.set(
        withTiming(leaving ? 0 : 1, motion.reducedFade, (finished) => {
          if (finished && leaving) scheduleOnRN(exited);
        }),
      );
      return;
    }
    if (!leaving) {
      y.set(withSpring(0, motion.spring.soft));
      return;
    }
    opacity.set(withTiming(0, { duration: motion.duration.standard, easing: motion.easing.standard }));
    y.set(
      withTiming(HIDDEN_Y, { duration: motion.duration.standard, easing: motion.easing.standard }, (finished) => {
        if (finished) scheduleOnRN(exited);
      }),
    );
    // `onExited` runs once the slide ends; a new callback must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving, reduceMotion, y, opacity]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.get(), transform: [{ translateY: y.get() }] }));

  const success = toast.kind === 'success';
  const circle = success ? colors.success : toast.kind === 'warning' ? colors.warning : colors.danger;
  const iconInk = toast.kind === 'warning' ? colors.onWarning : fixedWhite(colors);
  return (
    <Animated.View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={testID}
      style={[styles.pill, shadows.floating, { borderRadius: radii.pill, backgroundColor: colors.ink }, style]}
    >
      <View style={[styles.icon, { backgroundColor: circle }]}>
        {success ? <CheckIcon color={iconInk} size={18} /> : <AlertIcon color={iconInk} size={18} />}
      </View>
      <AppText variant="label" style={[styles.text, { color: colors.onInk }]}>
        {toast.text}
      </AppText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', alignItems: 'center', zIndex: 60 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingLeft: 8, paddingRight: 18, maxWidth: '100%' },
  icon: { width: ICON, height: ICON, borderRadius: ICON / 2, alignItems: 'center', justifyContent: 'center' },
  text: { fontFamily: fontFamily.medium, flexShrink: 1 },
});
