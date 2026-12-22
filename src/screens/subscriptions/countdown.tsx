// The days left on a subscription, as the Up next card and its own screen lead with, and the panel
// colour behind them.
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { AccentFill } from '@/components/accent-fill';
import { AppText } from '@/components/app-text';
import type { SubscriptionCard } from '@/hooks/subscription-view';
import { radii, tint, useTheme } from '@/theme';

/** Amber for a trial, which needs an answer. Any other plan takes its own accent. */
export function CountdownFill({ card }: { card: SubscriptionCard }) {
  const { colors } = useTheme();
  return card.trial ? <AccentFill color={colors.warning} from={0.5} to={0.16} /> : <AccentFill color={colors.wallet[card.accent]} from={0.46} to={0.12} />;
}

/**
 * Android cuts the tail of a letter such as y or p at the edge of a tight line. A line taller by
 * `room` at both edges, with the extra taken back as margin, looks the same.
 */
export const tailRoom = ({ lineHeight }: { lineHeight: number }, room: number) => ({ lineHeight: lineHeight + 2 * room, marginVertical: -room });
/** For "Today", and for "days" beside the number. */
const WORD_ROOM = 16;
const UNIT_ROOM = 2;

/** `large`: on the subscription's own screen. */
export function Countdown({ count, large }: { count: SubscriptionCard['count']; large?: boolean }) {
  const { colors, type } = useTheme();
  const variant = large ? 'countdownLarge' : 'countdown';
  const unit = large ? 'countdownUnitLarge' : 'countdownUnit';
  const word = count.unit === '';
  return (
    <View style={styles.count}>
      <AppText
        variant={variant}
        style={[{ color: colors.text }, word && [styles.word, tailRoom(type[variant], WORD_ROOM)]]}
        numberOfLines={1}
        // Five letters are wider than a small phone.
        adjustsFontSizeToFit={word}
        minimumFontScale={0.6}
      >
        {count.num}
      </AppText>
      {word ? null : (
        <AppText variant={unit} style={[{ color: colors.text }, tailRoom(type[unit], UNIT_ROOM)]}>
          {count.unit}
        </AppText>
      )}
    </View>
  );
}

export type PlanTagKind = 'kept' | 'trial' | 'priceUp';

/** The one tag beside a plan's name. "Price up": its last charge was more than the one before it. */
export const planTag = (card: Pick<SubscriptionCard, 'kept' | 'trial' | 'priceUp'>): PlanTagKind | null => (card.kept ? 'kept' : card.trial ? 'trial' : card.priceUp ? 'priceUp' : null);
export const PLAN_TAG_LABELS: Record<PlanTagKind, string> = { kept: 'Kept', trial: 'Free trial', priceUp: 'Price up' };

/** `large`: on the countdown panel. */
export function PlanTag({ kind, large }: { kind: PlanTagKind; large?: boolean }) {
  const { colors } = useTheme();
  const look = {
    kept: { bg: tint(colors.success, 0.16), fg: colors.successInk },
    trial: { bg: tint(colors.warning, 0.26), fg: colors.warningInk },
    priceUp: { bg: tint(colors.danger, 0.14), fg: colors.dangerInk },
  }[kind];
  return (
    <View style={[styles.tag, large && styles.largeTag, { backgroundColor: look.bg }]}>
      <AppText variant="micro" style={{ color: look.fg }}>
        {PLAN_TAG_LABELS[kind]}
      </AppText>
    </View>
  );
}

/** The drawn width. At 360 a runway stop has 30 left for a name beside "Free trial". */
const ROOMY = 390;

/** Names stay on one line, as drawn. With large text or a narrow window they take a second one instead of being cut. */
export function useNameLines(): number {
  const { fontScale, width } = useWindowDimensions();
  return fontScale > 1 || width < ROOMY ? 2 : 1;
}

const styles = StyleSheet.create({
  // Three digits and a large font are wider than a small phone, so the unit moves under them.
  count: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  word: { flexShrink: 1 },
  tag: { flexShrink: 0, paddingHorizontal: 7, paddingVertical: 2, borderRadius: radii.pill },
  largeTag: { paddingHorizontal: 8, paddingVertical: 3 },
});
