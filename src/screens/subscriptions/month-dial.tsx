// The month dial (design `subs-cal`): a ring with one dot a day and a bead on each charge day. The
// middle shows the month, or the day picked, which opens its subscription. Neighbouring beads sit on
// two rings, so each keeps its 44 pt target.
import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { BackIcon, ChevronRightIcon, type IconProps } from '@/components/icons';
import { CirclePressable, PressScale } from '@/components/press-scale';
import { type DialDay, type MonthDialView, useMonthDial } from '@/hooks/subscription-view';
import { useHaptics } from '@/hooks/use-haptics';
import type { SubscriptionsOverview } from '@/hooks/use-subscriptions';
import { fontFamily, motion, radii, tint, useTheme } from '@/theme';

import { useNameLines } from './countdown';

const DIAL = 300;
const BEAD = 44;
const EDGE = 26;
const INNER_STEP = 34;
const LABEL_OUT = 21;
const CENTRE = 168;
const TODAY_DOT = 12;
const DOT = 5;
const WEEK_MARKS = [1, 8, 15, 22, 29];
const PAGE_OFF = 0.35;
const PICKED_SCALE = 1.14;
/** The disc in the middle keeps its size, so its small text stops growing sooner. */
const MIDDLE_CAP = 1.2;

export function MonthDial({ data, onOpen }: { data: SubscriptionsOverview; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const dial = useMonthDial(data);
  const lines = useNameLines();
  const page = (go: () => void) => () => {
    haptics.selection();
    go();
  };
  return (
    <View testID="month-dial" style={[styles.card, { backgroundColor: colors.card }]}>
      <View style={styles.head}>
        <PageButton icon={BackIcon} label="Previous month" onPress={dial.back && page(dial.back)} testID="dial-back" />
        <AppText variant="subsTextStrong" accessibilityRole="header" accessibilityLiveRegion="polite" style={{ color: colors.text }}>
          {dial.title}
        </AppText>
        <PageButton icon={ChevronRightIcon} label="Next month" onPress={dial.next && page(dial.next)} testID="dial-next" />
      </View>
      <Ring dial={dial} onOpen={onOpen} />
      {dial.rows.map((row) => (
        <PressScale key={row.id} accessibilityRole="button" accessibilityLabel={`${row.name}, ${row.state}, ${row.amount}`} onPress={() => onOpen(row.id)} style={[styles.row, { borderTopColor: colors.hairline }]}>
          <View style={[styles.swatch, { backgroundColor: colors.wallet[row.accent] }]} />
          <AppText variant="subsText" style={[styles.grow, { color: colors.text }]} numberOfLines={lines}>
            {row.name}
          </AppText>
          <AppText variant="subsDetail" style={{ color: colors.textMuted }}>
            {row.state}
          </AppText>
          <AppText variant="subsTextStrong" style={{ color: colors.text }}>
            {row.amount}
          </AppText>
        </PressScale>
      ))}
      <View style={styles.key}>
        <KeyItem label="Due">
          <View style={[styles.keyDot, { backgroundColor: colors.text }]} />
        </KeyItem>
        <KeyItem label="Paid">
          <View style={[styles.keyDot, styles.keyRing, { borderColor: colors.text }]} />
        </KeyItem>
        <KeyItem label="Trial ends">
          <View style={[styles.keyHalo, { borderColor: tint(colors.warning, 0.5) }]}>
            <View style={[styles.keyDot, { backgroundColor: colors.warning }]} />
          </View>
        </KeyItem>
      </View>
    </View>
  );
}

function PageButton({ icon: Icon, label, onPress, testID }: { icon: (props: IconProps) => ReactNode; label: string; /** Null at the last month there is. */ onPress: (() => void) | null; testID: string }) {
  const { colors } = useTheme();
  return (
    <CirclePressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={!onPress}
      disabled={!onPress}
      onPress={onPress ?? undefined}
      testID={testID}
      style={[styles.page, { backgroundColor: colors.cardAlt, opacity: onPress ? 1 : PAGE_OFF }]}
    >
      <Icon color={colors.text} size={18} />
    </CirclePressable>
  );
}

function KeyItem({ label, children }: { label: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.keyItem}>
      {children}
      <AppText variant="subsCaption" style={{ color: colors.textMuted }}>
        {label}
      </AppText>
    </View>
  );
}

function Ring({ dial, onOpen }: { dial: MonthDialView; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const [width, setWidth] = useState(DIAL);
  const size = Math.min(DIAL, width);
  const radius = size / 2 - EDGE;
  const centre = Math.min(CENTRE, (radius - INNER_STEP) * 2);
  const at = (day: number, r: number) => {
    const angle = ((day - 1) / dial.length) * 2 * Math.PI - Math.PI / 2;
    return { x: size / 2 + r * Math.cos(angle), y: size / 2 + r * Math.sin(angle) };
  };
  // The ring closes: the last day of the month sits beside the first.
  const near = (a: number, b: number, days: number) => Math.min(Math.abs(a - b), dial.length - Math.abs(a - b)) <= days;
  const taken = (day: number) => dial.days.some((d) => near(d.day, day, 1));
  const dots = Array.from({ length: dial.length }, (_, i) => i + 1).filter((day) => !taken(day));
  const marks = WEEK_MARKS.filter((day) => day <= dial.length && !taken(day) && !(dial.today !== null && near(day, dial.today, 2)));
  const { picked, centre: middle } = dial;
  const single = picked?.charges.length === 1 ? picked.charges[0].subscriptionId : null;

  const middleText = (
    <>
      <AppText variant="subsDetail" maxFontSizeMultiplier={MIDDLE_CAP} style={{ color: colors.textMuted }}>
        {middle.over}
      </AppText>
      <AppText variant="figureSmall" style={{ color: colors.text }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {middle.big}
      </AppText>
      <View style={styles.middleLine}>
        <AppText variant="subsDetail" maxFontSizeMultiplier={MIDDLE_CAP} style={[styles.middleText, { color: colors.textMuted }]} numberOfLines={2}>
          {middle.line}
        </AppText>
        {single ? <ChevronRightIcon color={colors.textMuted} size={14} /> : null}
      </View>
    </>
  );
  const middleStyle = [styles.middle, { width: centre, height: centre, borderRadius: centre / 2, backgroundColor: picked ? colors.cardAlt : 'transparent' }];
  const middleSlot = { left: (size - centre) / 2, top: (size - centre) / 2 };

  return (
    <View style={styles.slot} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <View style={{ width: size, height: size }}>
        <View style={[styles.ring, { left: EDGE, top: EDGE, width: radius * 2, height: radius * 2, borderRadius: radius, borderColor: colors.hairline }]} />
        {dots.map((day) => {
          const today = day === dial.today;
          const d = today ? TODAY_DOT : DOT;
          const { x, y } = at(day, radius);
          return <View key={day} style={[styles.dot, { left: x - d / 2, top: y - d / 2, width: d, height: d, borderRadius: d, backgroundColor: today ? colors.ink : day <= dial.passed ? colors.textMuted : colors.dash }]} />;
        })}
        {marks.map((day) => (
          <Mark key={day} text={String(day)} {...at(day, radius + LABEL_OUT)} />
        ))}
        {dial.today !== null && !taken(dial.today) ? <Mark text="Today" strong {...at(dial.today, radius + LABEL_OUT)} /> : null}
        {single ? (
          <PressScale accessibilityRole="button" accessibilityLabel={`${middle.over}, ${middle.big}, ${middle.line}. Open`} onPress={() => onOpen(single)} testID="dial-centre" containerStyle={[styles.dot, middleSlot]} style={middleStyle}>
            {middleText}
          </PressScale>
        ) : (
          <View accessible accessibilityLiveRegion="polite" style={[styles.dot, middleSlot, middleStyle]} testID="dial-centre">
            {middleText}
          </View>
        )}
        {dial.days.map((day) => (
          <Bead
            key={day.on}
            day={day}
            label={dial.labelOf(day)}
            picked={day === picked}
            {...at(day.day, day.inner ? radius - INNER_STEP : radius)}
            onPress={() => {
              haptics.selection();
              dial.pick(day.on);
            }}
          />
        ))}
      </View>
    </View>
  );
}

const MARK_W = 44;
const MARK_H = 14;

/** A day number outside the ring. Hidden from screen readers: each bead names its date. */
function Mark({ text, x, y, strong }: { text: string; x: number; y: number; strong?: boolean }) {
  const { colors } = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.dot, { left: x - MARK_W / 2, top: y - MARK_H / 2, width: MARK_W }]}>
      <AppText variant="subsCaption" maxFontSizeMultiplier={1} style={[styles.mark, { color: strong ? colors.text : colors.textMuted, fontFamily: strong ? fontFamily.semiBold : fontFamily.regular }]}>
        {text}
      </AppText>
    </View>
  );
}

type BeadProps = { day: DialDay; label: string; picked: boolean; x: number; y: number; onPress: () => void };

function Bead({ day, label, picked, x, y, onPress }: BeadProps) {
  const { colors, reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  useEffect(() => {
    const to = picked ? PICKED_SCALE : 1;
    scale.set(reduceMotion ? to : withSpring(to, motion.spring.snappy));
  }, [picked, reduceMotion, scale]);
  const grow = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  const [first] = day.charges;
  const accent = colors.wallet[first.accent];
  const paid = day.state === 'paid';
  const trial = day.state === 'trial';
  const halo = picked ? colors.ink : trial ? tint(colors.warning, 0.5) : null;

  return (
    <Animated.View style={[styles.dot, { left: x - BEAD / 2, top: y - BEAD / 2 }, picked && styles.above, grow]}>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-pressed={picked}
        // Android has no pressed state for a button, so it reads this one.
        aria-selected={picked}
        onPress={onPress}
        testID={`bead-${day.day}`}
        style={[
          styles.bead,
          {
            backgroundColor: paid ? colors.card : trial ? colors.warning : accent,
            borderColor: paid ? accent : 'transparent',
            borderWidth: paid ? 2 : 0,
            boxShadow: `0px 0px 0px 3px ${colors.card}${halo ? `, 0px 0px 0px 5.5px ${halo}` : ''}`,
          },
        ]}
      >
        <AppText variant="label" maxFontSizeMultiplier={1} style={{ fontFamily: fontFamily.semiBold, color: paid ? colors.textMuted : colors.onWalletSmall }}>
          {day.charges.length > 1 ? `×${day.charges.length}` : first.initials}
        </AppText>
      </PressScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  card: { borderRadius: 32, padding: 16, paddingBottom: 20 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  page: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  slot: { alignItems: 'center', marginTop: 8 },
  ring: { position: 'absolute', borderWidth: 1.5 },
  dot: { position: 'absolute' },
  above: { zIndex: 1 },
  mark: { textAlign: 'center' },
  middle: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  middleLine: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  middleText: { textAlign: 'center', flexShrink: 1 },
  bead: { width: BEAD, height: BEAD, borderRadius: BEAD / 2, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, borderTopWidth: 1 },
  swatch: { width: 14, height: 14, borderRadius: 4 },
  key: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16, marginTop: 8 },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keyDot: { width: 10, height: 10, borderRadius: radii.pill },
  keyRing: { borderWidth: 1.5 },
  // The halo is a ring around the dot, so it takes no room of its own.
  keyHalo: { padding: 2, borderWidth: 1.5, borderRadius: radii.pill, margin: -3.5 },
});
