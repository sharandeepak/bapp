// The countdown (design "Countdown hero"): days left at 96 pt on amber for a trial or the plan's
// accent, then the reminders before the charge on one line. A stopped plan shows "Stopped".
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { CheckIcon, ClockIcon, WalletIcon } from '@/components/icons';
import { InitialsBadge } from '@/components/initials-badge';
import type { SubscriptionDetailView, TrackStopView } from '@/hooks/subscription-view';
import { tint, useTheme } from '@/theme';

import { useCrossfadeIn } from '@/components/card-parts';
import { BellIcon } from '../settings/icons';
import { Countdown, CountdownFill, PlanTag, tailRoom, useNameLines } from '../subscriptions/countdown';
import { PANEL_INK } from '../subscriptions/up-next';

/** Small text under the line of reminders. */
const SMALL_INK = 0.64;
/** For the p of "Stopped". */
const STOPPED_ROOM = 5;

const NODE = 22;
const LABEL = 96;
/** Two stops need this much between them for the time under each day, and this much for the day alone. */
const TIME_ROOM = 88;
const DAY_ROOM = 52;

export function Hero({ view }: { view: SubscriptionDetailView }) {
  const { colors, type } = useTheme();
  const fadeIn = useCrossfadeIn();
  const { card, cancelled, track } = view;
  const lines = useNameLines();
  const small = tint(colors.text, SMALL_INK);
  const tag = card.kept ? 'kept' : card.priceUp ? 'priceUp' : null;

  return (
    <View testID="subscription-hero" style={[styles.card, { backgroundColor: colors.card }]}>
      {cancelled ? null : <CountdownFill card={card} />}
      <View style={styles.top}>
        <InitialsBadge size={44} initials={card.initials} accent={cancelled ? null : card.accent} fontSize={15} strong onPanel={!cancelled} />
        <AppText variant="subsHeading" accessibilityRole="header" style={[styles.grow, { color: colors.text }]} numberOfLines={lines}>
          {card.name}
        </AppText>
        {tag && !cancelled ? <PlanTag large kind={tag} /> : null}
      </View>
      <Animated.View key={cancelled ? 'stopped' : 'live'} entering={fadeIn} style={styles.count}>
        {cancelled ? (
          <AppText variant="countdownStopped" style={[{ color: colors.textMuted }, tailRoom(type.countdownStopped, STOPPED_ROOM)]}>
            Stopped
          </AppText>
        ) : (
          <Countdown large count={card.count} />
        )}
      </Animated.View>
      <AppText variant="subsText" style={[styles.countLine, { color: tint(colors.text, PANEL_INK) }]}>
        {cancelled ? view.stoppedLine : card.line}
      </AppText>

      {track && !cancelled ? (
        <>
          <Track {...track} />
          <AppText variant="label" style={[styles.daily, { color: small }]}>
            No answer? bapp asks daily at 9:00 am.
          </AppText>
        </>
      ) : null}
      {!cancelled && !view.remindersOn ? (
        <AppText variant="subsDetail" style={[styles.note, { color: small }]}>
          Reminders are off for this one.
        </AppText>
      ) : null}
      {card.kept ? (
        <Animated.View entering={fadeIn} style={[styles.kept, { backgroundColor: tint(colors.card, 0.64) }]} testID="kept-note">
          <View style={[styles.check, { backgroundColor: colors.success }]}>
            <CheckIcon color={colors.onDanger} size={14} />
          </View>
          <AppText variant="subsDetail" style={[styles.grow, { color: colors.text }]}>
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
        <AppText variant="subsDetailStrong" maxFontSizeMultiplier={1.1} style={[text, styles.day, { color: colors.text }]} numberOfLines={1}>
          {stop.top}
        </AppText>
      ) : null}
      {day && time ? (
        <AppText variant="subsCaption" maxFontSizeMultiplier={1.1} style={[text, { color: tint(colors.text, SMALL_INK) }]} numberOfLines={1}>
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
  count: { marginTop: 20 },
  countLine: { marginTop: 6 },
  track: { height: 66, marginTop: 22 },
  daily: { marginTop: 10 },
  day: { lineHeight: 16 },
  line: { position: 'absolute', left: NODE / 2, right: NODE / 2, top: NODE / 2 - 1, height: 2, borderRadius: 2 },
  filled: { height: 2, borderRadius: 2 },
  stop: { position: 'absolute', top: 0, width: LABEL },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  note: { marginTop: 16 },
  kept: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 18 },
  check: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
