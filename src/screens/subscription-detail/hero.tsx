// The countdown (design "Countdown hero"): days left at 96 pt on amber for a trial or the plan's
// accent, then the reminders before the charge on one line. A stopped plan shows "Stopped".
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AccentFill } from '@/components/accent-fill';
import { AppText } from '@/components/app-text';
import { CheckIcon, ClockIcon, WalletIcon } from '@/components/icons';
import { InitialsBadge } from '@/components/initials-badge';
import type { SubscriptionDetailView, TrackStopView } from '@/hooks/subscription-view';
import { fontFamily, tint, useTheme } from '@/theme';

import { useCrossfadeIn } from '../onboarding/parts';
import { BellIcon } from '../settings/icons';
import { PANEL_INK } from '../subscriptions/up-next';

const NODE = 22;
const LABEL = 96;
/** Two stops need this much between them for the time under each day, and this much for the day alone. */
const TIME_ROOM = 88;
const DAY_ROOM = 52;

export function Hero({ view }: { view: SubscriptionDetailView }) {
  const { colors } = useTheme();
  const fadeIn = useCrossfadeIn();
  const { card, cancelled, track } = view;
  const soft = tint(colors.text, PANEL_INK);

  return (
    <View testID="subscription-hero" style={[styles.card, { backgroundColor: colors.card }]}>
      {cancelled ? null : <AccentFill color={card.trial ? colors.warning : colors.wallet[card.accent]} />}
      <View style={styles.top}>
        <InitialsBadge size={44} initials={card.initials} accent={cancelled ? null : card.accent} onPanel={!cancelled} />
        <AppText variant="screenTitle" accessibilityRole="header" style={[styles.grow, { color: colors.text }]}>
          {card.name}
        </AppText>
      </View>
      <Animated.View key={cancelled ? 'stopped' : 'live'} entering={fadeIn} style={styles.count}>
        <AppText variant={cancelled ? 'figure' : card.count.unit ? 'countdownLarge' : 'countdownWord'} style={{ color: cancelled ? colors.textDetail : colors.text }}>
          {cancelled ? 'Stopped' : card.count.num}
        </AppText>
        {!cancelled && card.count.unit ? (
          <AppText variant="countdownUnit" style={{ color: colors.text }}>
            {card.count.unit}
          </AppText>
        ) : null}
      </Animated.View>
      <AppText variant="body" style={{ color: soft }}>
        {cancelled ? view.stoppedLine : card.line}
      </AppText>

      {track && !cancelled && !card.kept ? (
        <>
          <Track {...track} />
          <AppText variant="label" style={{ color: soft }}>
            No answer? bapp asks daily at 9:00 am.
          </AppText>
        </>
      ) : null}
      {!cancelled && !view.remindersOn ? (
        <AppText variant="body" style={[styles.note, { color: soft }]}>
          Reminders are off for this one.
        </AppText>
      ) : null}
      {card.kept ? (
        <Animated.View entering={fadeIn} style={[styles.kept, { backgroundColor: tint(colors.card, 0.64) }]} testID="kept-note">
          <View style={[styles.check, { backgroundColor: colors.successInk }]}>
            <CheckIcon color={colors.card} size={14} />
          </View>
          <AppText variant="body" style={[styles.grow, { color: colors.text }]}>
            Kept for this charge. bapp asks again before the next one.
          </AppText>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** The reminders and the charge on one line. Each label shows as much as the room between two stops takes. */
function Track({ stops, progress }: NonNullable<SubscriptionDetailView['track']>) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const last = stops.length - 1;
  const length = Math.max(0, width - NODE);
  const room = length / last;
  // Close together, every other day is named, and the one beside the charge is not.
  const shows = (i: number) => i === last || room >= DAY_ROOM || (i % 2 === 0 && i < last - 1);
  return (
    <View accessibilityRole="list" accessibilityLabel="Reminders before this charge" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.track}>
      <View style={[styles.line, { backgroundColor: tint(colors.text, 0.18) }]}>
        <View style={[styles.filled, { width: length * progress, backgroundColor: colors.text }]} />
      </View>
      {width > 0 ? stops.map((stop, i) => <Stop key={stop.key} stop={stop} x={NODE / 2 + i * room} place={i / last} day={shows(i)} time={i === last || room >= TIME_ROOM} />) : null}
    </View>
  );
}

type StopProps = {
  stop: TrackStopView;
  /** The middle of its dot, from the track's left edge. */
  x: number;
  /** 0 at the line's start, 1 at its end. The first label starts at its dot, the last ends there. */
  place: number;
  day: boolean;
  time: boolean;
};

function Stop({ stop, x, place, day, time }: StopProps) {
  const { colors } = useTheme();
  const solid = stop.past || stop.kind === 'charge';
  const Icon = stop.kind === 'charge' ? WalletIcon : stop.past ? CheckIcon : stop.kind === 'alarm' ? BellIcon : ClockIcon;
  const align = place === 0 ? 'flex-start' : place === 1 ? 'flex-end' : 'center';
  const shift = place === 0 ? -NODE / 2 : place === 1 ? NODE / 2 - LABEL : -LABEL / 2;
  const text = { textAlign: place === 0 ? 'left' : place === 1 ? 'right' : 'center' } as const;
  return (
    <View accessible accessibilityLabel={`${stop.top}, ${stop.sub}${stop.past ? ', done' : ''}`} style={[styles.stop, { left: x + shift, alignItems: align }]}>
      <View style={[styles.node, { borderColor: colors.text, backgroundColor: solid ? colors.text : colors.card }]}>
        <Icon color={solid ? colors.card : colors.text} size={12} />
      </View>
      {day ? (
        <AppText variant="label" maxFontSizeMultiplier={1.1} style={[text, { fontFamily: fontFamily.medium, color: colors.text }]} numberOfLines={1}>
          {stop.top}
        </AppText>
      ) : null}
      {day && time ? (
        <AppText variant="micro" maxFontSizeMultiplier={1.1} style={[text, { fontFamily: fontFamily.regular, color: tint(colors.text, PANEL_INK) }]} numberOfLines={1}>
          {stop.sub}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  card: { borderRadius: 32, padding: 20, overflow: 'hidden' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  count: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8, marginTop: 10 },
  track: { height: 68, marginTop: 20 },
  line: { position: 'absolute', left: NODE / 2, right: NODE / 2, top: NODE / 2 - 1, height: 2, borderRadius: 2 },
  filled: { height: 2, borderRadius: 2 },
  stop: { position: 'absolute', top: 0, width: LABEL },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginBottom: 5 },
  note: { marginTop: 14 },
  kept: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 18 },
  check: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
