// Step 7: hold the ring and the months run until the goal is paid for. Letting go runs them back.
import { useEffect, useEffectEvent, useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedProps, useAnimatedReaction, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { AppText } from '@/components/app-text';
import { SecondaryPill } from '@/components/button';
import { RollingNumber } from '@/components/rolling-number';
import type { Onboarding } from '@/hooks/use-onboarding';
import { motion, useTheme } from '@/theme';

import { VeiledPicture } from './filling-picture';
import { Stage, StepTitle, useNumberWidth } from './stage';
import { shared } from './styles';

const HOLD_MS = 2600;
/** Letting go runs back this much faster. */
const BACK = 2.5;
const PAUSE_MS = 1100;
const MAX_RING = 320;
const STROKE = 10;
const RING_GAP = 10;
const SEGMENT_GAP = 4;
/** With more months than this, the ring is one line. */
const MAX_SEGMENTS = 36;
const NUMBER_SIZE = 56;
/** The words change at most this often in one run, however many months it has. */
const MAX_TICKS = 40;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function TimeStep({ flow }: { flow: Onboarding }) {
  const { colors, reduceMotion } = useTheme();
  const width = useNumberWidth();
  const { time } = flow;
  const [size, setSize] = useState(0);
  /** The title keeps its first height, so the ring stays put when shorter words replace it. */
  const [titleHeight, setTitleHeight] = useState(0);
  const [month, setMonth] = useState(0);
  const [paid, setPaid] = useState(false);
  const hold = useSharedValue(0);

  const radius = Math.max(0, (size - STROKE) / 2);
  const around = 2 * Math.PI * radius;
  const segments = time.months > 1 && time.months <= MAX_SEGMENTS ? time.months : 0;

  const { months } = time;
  const ticks = Math.min(months, MAX_TICKS);
  useAnimatedReaction(
    () => Math.ceil((Math.ceil(hold.get() * ticks) * months) / ticks),
    (at, before) => {
      if (at !== before) scheduleOnRN(setMonth, at);
    },
  );
  const sweep = useAnimatedProps(() => ({ strokeDashoffset: around * (1 - hold.get()) }));

  const finish = () => {
    // A finger that lifts on the very last frame may have started the way back already.
    hold.set(1);
    setPaid(true);
    flow.paid();
  };
  // Full already: `finish` is on its way, and a second press would run it twice.
  const isOver = () => paid || hold.get() >= 1;
  const run = (ms: number) => {
    if (isOver()) return;
    const left = (1 - hold.get()) * ms;
    hold.set(
      withTiming(1, { duration: left, easing: Easing.linear }, (done) => {
        if (done) scheduleOnRN(finish);
      }),
    );
  };
  const release = () => {
    if (isOver()) return;
    cancelAnimation(hold);
    hold.set(withTiming(0, { duration: (hold.get() * HOLD_MS) / BACK, easing: Easing.linear }));
  };
  const skipHold = () => {
    if (isOver()) return;
    if (!reduceMotion) return run(HOLD_MS / 2);
    finish();
  };

  // Back or Skip in the middle of a run: `finish` must not follow.
  useEffect(() => () => cancelAnimation(hold), [hold]);

  const advance = useEffectEvent(() => flow.next());
  useEffect(() => {
    if (!paid) return;
    const timer = setTimeout(() => advance(), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [paid]);

  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => setSize(Math.floor(Math.min(MAX_RING, layout.width - 32, layout.height - 16)));
  const now = time.at(month);

  return (
    <Stage
      testID="onboarding-time-screen"
      words={
        <View style={{ minHeight: titleHeight }} onLayout={({ nativeEvent: { layout } }) => setTitleHeight(Math.max(titleHeight, layout.height))}>
          <StepTitle centre>{paid ? 'Paid for. All of it.' : 'Hold to live through it.'}</StepTitle>
        </View>
      }
      footer={
        <View style={styles.numbers}>
          <AppText variant="screenTitle" style={{ color: colors.text }} testID="time-month">
            {now.month}
          </AppText>
          <RollingNumber value={paid ? time.price : now.saved} size={NUMBER_SIZE} maxWidth={width} color={colors.text} duration={motion.duration.standard} testID="time-saved" />
          <AppText variant="body" accessibilityLiveRegion="polite" style={[shared.centredText, { color: colors.textDetail }]} testID="time-line">
            {paid ? time.summary : 'set free so far'}
          </AppText>
          <View style={styles.button}>{paid ? null : <SecondaryPill label="Begin without holding" onPress={skipHold} testID="time-begin" />}</View>
        </View>
      }
    >
      <View style={[shared.fill, styles.middle]} onLayout={measure}>
        {size > 0 ? (
          <Pressable
            // The button below does the same for a screen reader.
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            onPressIn={() => run(HOLD_MS)}
            onPressOut={release}
            pressRetentionOffset={size}
            style={{ width: size, height: size }}
            testID="time-ring"
          >
            <Svg width={size} height={size} style={styles.ring}>
              <Circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={colors.dash} strokeWidth={STROKE} />
              <AnimatedCircle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={colors.ink} strokeWidth={STROKE} strokeDasharray={[around, around]} animatedProps={sweep} />
              {/* Gaps in the ground's colour cut the ring into months. */}
              {segments > 0 ? (
                <Circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={colors.canvas} strokeWidth={STROKE + 2} strokeDasharray={[SEGMENT_GAP, around / segments - SEGMENT_GAP]} strokeDashoffset={SEGMENT_GAP / 2} />
              ) : null}
            </Svg>
            <View style={styles.picture} pointerEvents="none">
              <VeiledPicture kind={flow.goal.kind} size={size - 2 * (STROKE + RING_GAP)} share={hold} />
            </View>
          </Pressable>
        ) : null}
      </View>
    </Stage>
  );
}

const styles = StyleSheet.create({
  middle: { alignItems: 'center', justifyContent: 'center' },
  // The first month starts at 12 o'clock.
  ring: { position: 'absolute', transform: [{ rotate: '-90deg' }] },
  picture: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  numbers: { alignItems: 'center', gap: 2 },
  button: { minHeight: 56, justifyContent: 'flex-end', paddingTop: 12 },
});
