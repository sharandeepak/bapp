// Subscription spend (design `subs-bar`): 12 months and the next 3 in columns stacked by plan, then
// the picked month's plans. A column is thinner than a fingertip, so sliding along the chart picks the
// month under the finger as well. Paid is solid. Expected is striped with an outline, so the
// difference does not rest on colour.
import { type ComponentRef, useId, useRef } from 'react';
import { type GestureResponderEvent, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { PressScale } from '@/components/press-scale';
import { useSpendMonths } from '@/hooks/subscription-view';
import { useHaptics } from '@/hooks/use-haptics';
import type { SubscriptionsOverview } from '@/hooks/use-subscriptions';
import { fontFamily, tint, useTheme } from '@/theme';

import { useNameLines } from './countdown';

const COLUMN = 118;
const CHART = 148;
/** The letter under a column, with the space over it. */
const LETTER = 22;
const MIN_PART = 3;
const PART_GAP = 2;
const COLUMN_GAP = 4;
const IDLE = 0.55;

export function SpendMonths({ data, onOpen }: { data: SubscriptionsOverview; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const spend = useSpendMonths(data);
  const lines = useNameLines();
  const at = spend.columns.findIndex((column) => column.picked);
  const pick = (index: number) => {
    if (index === at) return;
    haptics.selection();
    spend.pick(spend.columns[index].month);
  };
  const chart = useRef<ComponentRef<typeof View>>(null);
  const frame = useRef({ x: 0, width: 0 });
  const measure = () =>
    chart.current?.measureInWindow((x, _y, width) => {
      frame.current = { x, width };
    });
  const from = useRef({ x: 0, y: 0 });
  const pickAt = (pageX: number) => {
    const { x, width } = frame.current;
    const index = Math.floor(((pageX - x) / width) * spend.columns.length);
    if (width > 0) pick(Math.max(0, Math.min(spend.columns.length - 1, index)));
  };
  /** Sideways only: a vertical drag still scrolls the screen, and a tap still goes to its column. */
  const slides = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    const dx = Math.abs(pageX - from.current.x);
    return dx > SLIDE_START && dx > Math.abs(pageY - from.current.y);
  };
  return (
    <View testID="spend-months" style={[styles.card, { backgroundColor: colors.card }]}>
      <AppText variant="subsDetail" style={{ color: colors.textMuted }}>
        {spend.title}
      </AppText>
      <AppText
        variant="figure"
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${spend.title}, ${spend.total}`}
        style={{ color: colors.text }}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        testID="spend-total"
      >
        {spend.total}
      </AppText>
      <View
        ref={chart}
        onLayout={measure}
        // Notes where the finger landed and leaves the touch to the column under it.
        onStartShouldSetResponderCapture={({ nativeEvent: { pageX, pageY } }) => {
          from.current = { x: pageX, y: pageY };
          return false;
        }}
        onMoveShouldSetResponder={slides}
        // True keeps the scrolling screen from taking the slide back.
        onResponderGrant={() => true}
        onResponderMove={(event) => pickAt(event.nativeEvent.pageX)}
        onResponderTerminationRequest={() => false}
        style={styles.chart}
        testID="spend-chart"
      >
        {spend.columns.map((column, i) => (
          <Pressable
            key={column.month}
            accessibilityRole="button"
            accessibilityLabel={column.label}
            aria-pressed={column.picked}
            // Android has no pressed state for a button, so it reads this one.
            aria-selected={column.picked}
            onPress={() => pick(i)}
            hitSlop={COLUMN_SLOP}
            testID={`spend-${column.month}`}
            style={[styles.column, { opacity: column.picked ? 1 : IDLE }]}
          >
            <View style={styles.parts}>
              {column.parts.map((part) => (
                <Swatch key={part.key} color={colors.wallet[part.accent]} paid={part.paid} style={{ flexShrink: 1, height: Math.max(MIN_PART, Math.round(part.share * COLUMN)) }} />
              ))}
            </View>
            <AppText variant="subsCaption" maxFontSizeMultiplier={1} style={[styles.letter, { color: column.picked ? colors.text : colors.textMuted, fontFamily: column.picked ? fontFamily.semiBold : fontFamily.regular }]}>
              {column.letter}
            </AppText>
          </Pressable>
        ))}
      </View>
      <View style={[styles.rows, { borderTopColor: colors.hairline }]}>
        {spend.rows.length === 0 ? (
          <AppText variant="subsText" style={[styles.none, { color: colors.textMuted }]}>
            No charges this month.
          </AppText>
        ) : null}
        {spend.rows.map((row) => (
          <PressScale key={row.key} accessibilityRole="button" accessibilityLabel={`${row.name}, ${row.state ? `${row.state}, ` : ''}${row.amount}`} onPress={() => onOpen(row.id)} hitSlop={ROW_SLOP} style={styles.row}>
            <Swatch color={colors.wallet[row.accent]} paid={row.paid} style={styles.swatch} />
            <AppText variant="subsText" style={[styles.grow, { color: colors.text }]} numberOfLines={lines}>
              {row.name}
            </AppText>
            {row.state ? (
              <AppText variant="subsDetail" style={{ color: colors.textMuted }}>
                {row.state}
              </AppText>
            ) : null}
            <AppText variant="subsTextStrong" style={[styles.amount, { color: colors.text }]}>
              {row.amount}
            </AppText>
          </PressScale>
        ))}
      </View>
    </View>
  );
}

/** Solid when paid, diagonal stripes with an outline when expected. */
function Swatch({ color, paid, style }: { color: string; paid: boolean; style: { height?: number; width?: number; flexShrink?: number } }) {
  // Each pattern needs its own id: on web every inline SVG shares one id space.
  const id = `stripe${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  if (paid) return <View style={[styles.part, style, { backgroundColor: color }]} />;
  return (
    <View style={[styles.part, style, { backgroundColor: tint(color, 0.28) }]}>
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <Pattern id={id} patternUnits="userSpaceOnUse" width={5.5} height={5.5} patternTransform="rotate(45)">
            <Rect width={2.5} height={5.5} fill={color} />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.outline, { borderColor: color }]} />
    </View>
  );
}

/** Rows are 40 high, as drawn. The first and last targets grow by 2, and the ones between share their edges. */
const ROW_SLOP = { top: 2, bottom: 2 };
/** How far a finger moves sideways before it slides along the chart. */
const SLIDE_START = 6;
/** The gap between two columns belongs to both. */
const COLUMN_SLOP = { left: COLUMN_GAP / 2, right: COLUMN_GAP / 2 };

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  card: { borderRadius: 32, padding: 20 },
  chart: { flexDirection: 'row', gap: COLUMN_GAP, height: CHART, marginTop: 16 },
  column: { flex: 1, height: CHART, justifyContent: 'flex-end' },
  // More than five plans in the top month: the parts shrink to fit, and stay under the total.
  parts: { gap: PART_GAP, maxHeight: CHART - LETTER },
  part: { borderRadius: 4, overflow: 'hidden' },
  outline: { borderWidth: 1.5, borderRadius: 4 },
  letter: { textAlign: 'center', marginTop: 8 },
  rows: { marginTop: 14, paddingTop: 4, borderTopWidth: 1 },
  none: { paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  swatch: { width: 14, height: 14 },
  amount: { minWidth: 64, textAlign: 'right' },
});
