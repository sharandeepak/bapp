// Pending banner from the design system: a card pill with a warning spinner (one turn per
// 900 ms), the waiting text and a Cancel pill. With `onPaid` the Paid and Cancel pills move to
// a second row in a card, so the text keeps the full width on a 360 dp phone. When `visible`
// turns false it fades (240 ms) and collapses its height (360 ms), so the cards below slide up,
// then calls `onCollapsed`.
// With Reduce Motion it fades over 160 ms, then drops out, and the spinner pulses instead.
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { AppText } from '@/components/app-text';
import { SecondaryPill } from '@/components/button';
import { motion, tint, useTheme } from '@/theme';

type Props = {
  /** "Waiting for bank SMS. ₹200 to Sharma Tea Stall." */
  text: string;
  /** Set false to collapse the banner; unmount it from `onCollapsed`. */
  visible: boolean;
  onCancel: () => void;
  /** Shows a "Paid" pill: the payment went through but no bank SMS confirmed it. */
  onPaid?: () => void;
  /** Disables both pills while a Paid or Cancel write runs, so a second tap cannot repeat it. */
  busy?: boolean;
  onCollapsed?: () => void;
  /** Space above the banner inside the collapsing area, such as 12 under the summary card. */
  topGap?: number;
  testID?: string;
};

const SPINNER = 18;
const SPINNER_TRACK_ALPHA = 0.3;

export function PendingBanner({ text, visible, onCancel, onPaid, busy, onCollapsed, topGap = 0, testID }: Props) {
  const { colors, radii, reduceMotion } = useTheme();
  const height = useSharedValue(-1);
  const opacity = useSharedValue(visible ? 1 : 0);
  const measured = useRef(0);

  useEffect(() => {
    const done = () => onCollapsed?.();
    if (visible) {
      opacity.set(withTiming(1, reduceMotion ? motion.reducedFade : { duration: motion.duration.standard, easing: motion.easing.standard }));
      if (measured.current > 0) height.set(withTiming(measured.current, { duration: motion.duration.emphasis, easing: motion.easing.standard, reduceMotion: ReduceMotion.Never }));
      return;
    }
    height.set(measured.current);
    if (reduceMotion) {
      opacity.set(
        withTiming(0, motion.reducedFade, (finished) => {
          if (!finished) return;
          height.set(0);
          scheduleOnRN(done);
        }),
      );
      return;
    }
    opacity.set(withTiming(0, { duration: motion.duration.standard, easing: motion.easing.standard }));
    height.set(
      withTiming(0, { duration: motion.duration.emphasis, easing: motion.easing.standard }, (finished) => {
        if (finished) scheduleOnRN(done);
      }),
    );
    // `onCollapsed` is read when the collapse ends; a new callback must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduceMotion, height, opacity]);

  const wrapStyle = useAnimatedStyle(() => {
    const h = height.get();
    return h < 0 ? { opacity: opacity.get() } : { height: h, opacity: opacity.get() };
  });

  const cancel = <SecondaryPill label="Cancel" accessibilityLabel="Cancel payment" surface="card" disabled={busy} onPress={onCancel} testID="pending-cancel" />;

  return (
    <Animated.View
      style={[styles.wrap, wrapStyle]}
      testID={testID}
      // While it collapses, Paid and Cancel must not take a press or screen reader focus.
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
    >
      <View
        onLayout={(event) => {
          measured.current = event.nativeEvent.layout.height;
          if (visible && height.get() >= 0) height.set(measured.current);
        }}
        style={{ paddingTop: topGap }}
      >
        {onPaid ? (
          <View style={[styles.card, { borderRadius: radii.card, backgroundColor: colors.card }]} accessibilityLiveRegion="polite">
            <View style={styles.message}>
              <Spinner />
              <AppText variant="label" style={[styles.text, { color: colors.text }]}>
              {text}
            </AppText>
            </View>
            <View style={styles.actions}>
              <SecondaryPill label="Paid" accessibilityLabel="Mark as paid" surface="card" disabled={busy} onPress={onPaid} testID="pending-paid" />
              {cancel}
            </View>
          </View>
        ) : (
          <View style={[styles.banner, { borderRadius: radii.pill, backgroundColor: colors.card }]} accessibilityLiveRegion="polite">
            <Spinner />
            <AppText variant="label" style={[styles.text, { color: colors.text }]}>
              {text}
            </AppText>
            {cancel}
          </View>
        )}
      </View>
    </Animated.View>
  );
}

function Spinner() {
  const { colors, reduceMotion } = useTheme();
  const turn = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      const fade = { duration: motion.duration.spinnerTurn / 2, reduceMotion: ReduceMotion.Never };
      turn.set(withRepeat(withSequence(withTiming(0.4, fade), withTiming(1, fade)), -1));
    } else {
      turn.set(0);
      turn.set(withRepeat(withTiming(1, { duration: motion.duration.spinnerTurn, easing: Easing.linear }), -1));
    }
    return () => cancelAnimation(turn);
  }, [reduceMotion, turn]);

  const style = useAnimatedStyle(() =>
    reduceMotion ? { opacity: turn.get() } : { transform: [{ rotate: `${turn.get() * 360}deg` }] },
  );

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.spinner,
        { borderColor: tint(colors.warning, SPINNER_TRACK_ALPHA), borderTopColor: colors.warning },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingRight: 8, paddingLeft: 18 },
  card: { gap: 8, padding: 8, paddingLeft: 18 },
  message: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 6, paddingRight: 10 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  text: { flex: 1, minWidth: 0 },
  spinner: { width: SPINNER, height: SPINNER, borderRadius: SPINNER / 2, borderWidth: 2 },
});
