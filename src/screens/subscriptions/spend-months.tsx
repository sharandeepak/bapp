// Subscription spend (design `subs-bar`): 12 months and the next 3 in columns stacked by plan, then
// the picked month's plans. A column is thinner than a fingertip, so the arrows step one month at a
// time as well. Paid is solid. Expected is striped with an outline, so the difference
// does not rest on colour.
import { useId } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { IconButton } from '@/components/button';
import { BackIcon, ChevronRightIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { useSpendMonths } from '@/hooks/subscription-view';
import { useHaptics } from '@/hooks/use-haptics';
import type { SubscriptionsOverview } from '@/hooks/use-subscriptions';
import { fontFamily, tint, useTheme } from '@/theme';

const COLUMN = 118;
const CHART = 148;
const MIN_PART = 3;
const PART_GAP = 2;
const COLUMN_GAP = 4;
const IDLE = 0.55;

export function SpendMonths({ data, onOpen }: { data: SubscriptionsOverview; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const spend = useSpendMonths(data);
  const at = spend.columns.findIndex((column) => column.picked);
  const pick = (index: number) => {
    if (index === at) return;
    haptics.selection();
    spend.pick(spend.columns[index].month);
  };
  return (
    <View testID="spend-months" style={[styles.card, { backgroundColor: colors.card }]}>
      <View style={styles.head}>
        <AppText variant="body" style={[styles.grow, { color: colors.textDetail }]}>
          {spend.title}
        </AppText>
        <IconButton compact surface="card" icon={BackIcon} accessibilityLabel="Previous month" onPress={() => pick(at - 1)} disabled={at <= 0} testID="spend-back" />
        <IconButton compact surface="card" icon={ChevronRightIcon} accessibilityLabel="Next month" onPress={() => pick(at + 1)} disabled={at === spend.columns.length - 1} testID="spend-next" />
      </View>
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
      <View style={styles.chart}>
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
            style={styles.column}
          >
            <View style={[styles.parts, { opacity: column.picked ? 1 : IDLE }]}>
              {column.parts.map((part) => (
                <Swatch key={part.key} color={colors.wallet[part.accent]} paid={part.paid} style={{ height: Math.max(MIN_PART, Math.round(part.share * COLUMN) - PART_GAP) }} />
              ))}
            </View>
            <AppText variant="micro" maxFontSizeMultiplier={1} style={[styles.letter, { color: column.picked ? colors.text : colors.textDetail, fontFamily: column.picked ? fontFamily.semiBold : fontFamily.regular }]}>
              {column.letter}
            </AppText>
          </Pressable>
        ))}
      </View>
      <View style={[styles.rows, { borderTopColor: colors.hairline }]}>
        {spend.rows.length === 0 ? (
          <AppText variant="body" style={[styles.none, { color: colors.textDetail }]}>
            No charges this month.
          </AppText>
        ) : null}
        {spend.rows.map((row) => (
          <PressScale key={row.key} accessibilityRole="button" accessibilityLabel={`${row.name}, ${row.state ? `${row.state}, ` : ''}${row.amount}`} onPress={() => onOpen(row.id)} style={styles.row}>
            <Swatch color={colors.wallet[row.accent]} paid={row.paid} style={styles.swatch} />
            <AppText variant="body" style={[styles.grow, { color: colors.text }]} numberOfLines={1}>
              {row.name}
            </AppText>
            {row.state ? (
              <AppText variant="label" style={{ color: colors.textDetail }}>
                {row.state}
              </AppText>
            ) : null}
            <AppText variant="amount" style={[styles.amount, { color: colors.text }]}>
              {row.amount}
            </AppText>
          </PressScale>
        ))}
      </View>
    </View>
  );
}

/** Solid when paid, diagonal stripes with an outline when expected. */
function Swatch({ color, paid, style }: { color: string; paid: boolean; style: { height?: number; width?: number } }) {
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

/** The gap between two columns belongs to both. */
const COLUMN_SLOP = { left: COLUMN_GAP / 2, right: COLUMN_GAP / 2 };

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  card: { borderRadius: 32, padding: 20 },
  chart: { flexDirection: 'row', gap: COLUMN_GAP, height: CHART, marginTop: 16 },
  column: { flex: 1, height: CHART, justifyContent: 'flex-end' },
  parts: { gap: PART_GAP },
  part: { borderRadius: 4, overflow: 'hidden' },
  outline: { borderWidth: 1.5, borderRadius: 4 },
  letter: { textAlign: 'center', letterSpacing: 0, marginTop: 4 },
  rows: { marginTop: 14, paddingTop: 4, borderTopWidth: 1 },
  none: { paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  swatch: { width: 14, height: 14 },
  amount: { minWidth: 64, textAlign: 'right' },
});
