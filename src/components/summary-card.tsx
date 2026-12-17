// Home summary card from design/WalletsApp.dc.html (`home`): the ink summary surface with the
// month, total left, a segmented ring (one segment per limited wallet, sized by its monthly
// amount, with round gaps), a legend, the reset date and a cut-out "Scan & pay" pill.
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { AmountText } from '@/components/amount-text';
import { AppText } from '@/components/app-text';
import { ActionPill } from '@/components/button';
import { displayINR } from '@/components/format';
import { ScanIcon } from '@/components/icons';
import { CutOutSlot } from '@/components/shapes';
import type { Paise } from '@/types/ledger';
import { fontFamily, motion, tint, useLayout, useTheme, type WalletAccent } from '@/theme';

export type SummarySegment = {
  id: string;
  emoji: string;
  name: string;
  accent: WalletAccent;
  /** Monthly amount; sets the segment's share of the ring. */
  monthly: Paise;
  left: Paise;
  /** Share of the monthly amount still left, 0 to 1 (from the hook). */
  progress: number;
  isOverspent: boolean;
};

type Props = {
  /** "November". */
  monthLabel: string;
  totalLeft: Paise;
  totalMonthly: Paise;
  /** Limited wallets only. "Other" has no monthly amount and no segment. */
  segments: SummarySegment[];
  /** "Resets 1 Dec". */
  resetLabel: string;
  actionLabel?: string;
  onActionPress: () => void;
  testID?: string;
};

/** Design size of the ring. The SVG draws at this size and scales to `summaryRing` from `useLayout()`. */
const RING = 104;
const RADIUS = 44;
const STROKE = 10;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** Arc length cut between segments. Round caps eat 10 of it, leaving an 8 gap. */
const SEGMENT_GAP = 18;
const TRACK_OPACITY = 0.28;
/** The legend dot carries a 2 pt ring of its accent at 30%. */
const LEGEND_RING_ALPHA = 0.3;

export function SummaryCard({ monthLabel, totalLeft, totalMonthly, segments, resetLabel, actionLabel = 'Scan & pay', onActionPress, testID }: Props) {
  const { colors, radii, spacing } = useTheme();
  const { summaryRing } = useLayout();
  const arcs = ringArcs(segments);

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        { borderRadius: radii.hero, padding: spacing.cardPadding, backgroundColor: colors.summary },
      ]}
    >
      <AppText variant="label" style={{ color: colors.summaryMuted }}>
        {monthLabel}
      </AppText>
      <AmountText amount={totalLeft} accessibilityLabel={`Left in ${monthLabel}`} variant="display" style={[styles.total, { color: colors.summaryText }]} />
      <AppText variant="label" style={{ color: colors.summaryMuted }}>
        {`left of ${displayINR(totalMonthly)}`}
      </AppText>

      <View style={styles.ringRow}>
        {/* Rotated a quarter turn so the first segment starts at 12 o'clock. */}
        <View style={[styles.ring, { width: summaryRing, height: summaryRing }]}>
          <Svg width={summaryRing} height={summaryRing} viewBox={`0 0 ${RING} ${RING}`}>
            {arcs.map(({ segment, start: from, length }) => (
              <RingSegment key={segment.id} color={colors.wallet[segment.accent]} start={from} length={length} progress={segment.progress} />
            ))}
          </Svg>
        </View>
        <View style={styles.legend}>
          {segments.map((segment) => (
            <View
              key={segment.id}
              style={styles.legendRow}
              accessible
              accessibilityLabel={`${segment.name}, ${displayINR(segment.left)} left${segment.isOverspent ? ', overspent' : ''}`}
            >
              <View style={[styles.legendRing, { backgroundColor: tint(colors.wallet[segment.accent], LEGEND_RING_ALPHA) }]}>
                <View style={[styles.legendDot, { backgroundColor: colors.wallet[segment.accent] }]} />
              </View>
              <AppText variant="label" style={[styles.legendName, { color: colors.summaryText }]} numberOfLines={1}>
                {`${segment.emoji} ${segment.name}`}
              </AppText>
              <AmountText amount={segment.left} variant="label" style={[styles.legendAmount, { color: segment.isOverspent ? colors.danger : colors.summaryText }]} />
            </View>
          ))}
        </View>
      </View>

      <View style={styles.resetRow}>
        <AppText variant="label" style={{ color: colors.summaryMuted }}>
          {resetLabel}
        </AppText>
      </View>

      {/* 1 pt past the card edge, so no sliver of the ink card shows beside the slot on Android. */}
      <CutOutSlot offset={1}>
        <ActionPill label={actionLabel} icon={ScanIcon} tone="summary" onPress={onActionPress} />
      </CutOutSlot>
    </View>
  );
}

/** Each segment's start along the ring and its length, sized by its share of the monthly total. */
function ringArcs(segments: SummarySegment[]) {
  const total = segments.reduce((sum, segment) => sum + segment.monthly, 0);
  const shares = segments.map((segment) => (total > 0 ? (segment.monthly / total) * CIRCUMFERENCE : 0));
  return segments.map((segment, i) => ({
    segment,
    start: shares.slice(0, i).reduce((sum, share) => sum + share, 0),
    length: Math.max(0.01, shares[i] - SEGMENT_GAP),
  }));
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** One wallet's arc: a 28% track and a fill that eases to its new length over 360 ms (jumps with Reduce Motion). */
function RingSegment({ color, start, length, progress }: { color: string; start: number; length: number; progress: number }) {
  const { reduceMotion } = useTheme();
  const fill = useSharedValue(0);
  const target = length * Math.max(0, Math.min(1, progress));

  useEffect(() => {
    // Reduce Motion: the arc jumps to its length, as count-ups do.
    fill.set(reduceMotion ? target : withTiming(target, { duration: motion.duration.emphasis, easing: motion.easing.standard }));
  }, [fill, target, reduceMotion]);

  const fillProps = useAnimatedProps(() => {
    const value = fill.get();
    return {
      strokeDasharray: [Math.max(0.01, value), CIRCUMFERENCE],
      // A sliver under half a point would still draw two round caps: hide it.
      strokeOpacity: value > 0.5 ? 1 : 0,
    };
  });

  const common = {
    cx: RING / 2,
    cy: RING / 2,
    r: RADIUS,
    fill: 'none',
    stroke: color,
    strokeWidth: STROKE,
    strokeLinecap: 'round' as const,
    strokeDashoffset: -(start + SEGMENT_GAP / 2),
  };

  return (
    <>
      <Circle {...common} strokeOpacity={TRACK_OPACITY} strokeDasharray={[length, CIRCUMFERENCE]} />
      <AnimatedCircle {...common} animatedProps={fillProps} />
    </>
  );
}

const styles = StyleSheet.create({
  card: { position: 'relative' },
  total: { marginTop: 4 },
  ring: { transform: [{ rotate: '-90deg' }] },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 20 },
  legend: { flex: 1, minWidth: 0, gap: 8 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  legendRing: { width: 14, height: 14, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendName: { flex: 1, minWidth: 0, fontFamily: fontFamily.medium },
  legendAmount: { fontFamily: fontFamily.medium },
  resetRow: { minHeight: 52, marginTop: 12, justifyContent: 'center' },
});
