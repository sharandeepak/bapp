// The runway (design "Runway"): one stop for each live plan at its next charge, on a rail, spaced
// by the days between them. Stopped plans sit under it in dashed boxes.
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { AlertIcon, ChevronRightIcon } from '@/components/icons';
import { InitialsBadge } from '@/components/initials-badge';
import { PressScale } from '@/components/press-scale';
import type { RunwayView, StopView, StoppedView } from '@/hooks/subscription-view';
import { RiseIn } from '@/screens/activity/entry-list';
import { fontScaleCap, radii, tint, tintAlpha, type, useTheme } from '@/theme';

const DATE_WIDTH = 44;
const NODE_WIDTH = 36;
const NODE = 14;
const NODE_RING = 4;
const RAIL = 2;
const TEXT_INSET = DATE_WIDTH + NODE_WIDTH + 4;
/** The least room for a name at font scale 1. With less, the amount moves under it. */
const NAME_WIDTH = 64;

/** `alone`: the only live plan is in the Up next card, so the rail has no stop to show. */
export function Runway({ rows, alone, onOpen }: { rows: RunwayView[]; alone: boolean; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  if (rows.length === 0) {
    return alone ? (
      <AppText variant="body" testID="runway-empty" style={[styles.none, { color: colors.textDetail }]}>
        Nothing else is coming up.
      </AppText>
    ) : null;
  }
  return (
    <View testID="runway" style={styles.runway}>
      <View style={[styles.rail, { backgroundColor: colors.dash }]} />
      {rows.map((row) => {
        if (row.kind === 'stop') {
          return (
            <RiseIn key={row.key} index={row.index} rise>
              <Stop stop={row.stop} onOpen={onOpen} />
            </RiseIn>
          );
        }
        if (row.kind === 'month') {
          return (
            <AppText key={row.key} variant="overline" accessibilityRole="header" accessibilityLabel={row.label} style={[styles.month, { color: colors.textDetail }]}>
              {row.label.toUpperCase()}
            </AppText>
          );
        }
        return (
          <View key={row.key} style={[styles.gap, { minHeight: row.height }]}>
            {row.label ? (
              <AppText variant="body" style={{ color: colors.textDetail }}>
                {row.label}
              </AppText>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function Stop({ stop, onOpen }: { stop: StopView; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const nameWidth = Math.ceil(NAME_WIDTH * fontScaleCap(type.body.maxScale, fontScale));
  const tag = stop.kept ? { text: 'Kept', bg: tint(colors.success, tintAlpha.successTag), fg: colors.successInk } : stop.trial ? { text: 'Free trial', bg: tint(colors.warning, tintAlpha.warningTag), fg: colors.warningInk } : null;
  return (
    <View style={styles.stop}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.date}>
        <AppText variant="dayNumber" style={{ color: colors.text }}>
          {stop.day}
        </AppText>
        <AppText variant="micro" style={{ color: colors.textDetail }}>
          {stop.weekday}
        </AppText>
      </View>
      <View style={styles.nodeColumn}>
        <View style={[styles.node, { borderColor: colors.canvas, backgroundColor: stop.trial ? colors.warning : colors.wallet[stop.accent] }]} />
      </View>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={`${stop.name}${tag ? `, ${tag.text}` : ''}, ${stop.amount} ${stop.per}, ${stop.date}, ${stop.when}`}
        onPress={() => onOpen(stop.id)}
        testID={`stop-${stop.name}`}
        containerStyle={styles.grow}
        style={[styles.plan, { backgroundColor: colors.card }]}
      >
        <InitialsBadge initials={stop.initials} accent={stop.accent} />
        <View style={styles.facts}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: nameWidth }}>
            <View style={styles.nameRow}>
              <AppText variant="cardTitle" style={[styles.name, { color: colors.text }]} numberOfLines={2}>
                {stop.name}
              </AppText>
              {tag ? (
                <View style={[styles.tag, { backgroundColor: tag.bg }]}>
                  <AppText variant="micro" style={{ color: tag.fg }}>
                    {tag.text}
                  </AppText>
                </View>
              ) : null}
            </View>
            <AppText variant="body" style={{ color: colors.textDetail }}>
              {stop.when}
            </AppText>
          </View>
          <View style={styles.amount}>
            <AppText variant="amount" style={{ color: colors.text }}>
              {stop.amount}
            </AppText>
            <AppText variant="micro" style={{ color: colors.textDetail }}>
              {stop.per}
            </AppText>
          </View>
        </View>
      </PressScale>
    </View>
  );
}

export function StoppedPlans({ plans, onOpen }: { plans: StoppedView[]; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  if (plans.length === 0) return null;
  return (
    <View style={styles.stopped} testID="stopped-plans">
      <AppText variant="overline" accessibilityRole="header" accessibilityLabel="Stopped" style={[styles.stoppedTitle, { color: colors.textDetail }]}>
        STOPPED
      </AppText>
      {plans.map((plan) => (
        <PressScale
          key={plan.id}
          accessibilityRole="button"
          accessibilityLabel={`${plan.name}, ${plan.meta}`}
          onPress={() => onOpen(plan.id)}
          testID={`stopped-${plan.name}`}
          style={[styles.plan, styles.dashed, { borderColor: colors.dash }]}
        >
          <InitialsBadge initials={plan.initials} accent={null} />
          <View style={styles.grow}>
            <AppText variant="cardTitle" style={{ color: colors.text }} numberOfLines={2}>
              {plan.name}
            </AppText>
            <View style={styles.meta}>
              {plan.warn ? <AlertIcon color={colors.warningInk} size={14} /> : null}
              <AppText variant="body" style={[styles.name, { color: plan.warn ? colors.warningInk : colors.textDetail }]}>
                {plan.meta}
              </AppText>
            </View>
          </View>
          <ChevronRightIcon color={colors.textMuted} size={18} />
        </PressScale>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  runway: { paddingBottom: 24 },
  rail: { position: 'absolute', left: DATE_WIDTH + (NODE_WIDTH - RAIL) / 2, top: 0, bottom: 0, width: RAIL, borderRadius: RAIL },
  month: { paddingTop: 4, paddingBottom: 10, paddingLeft: TEXT_INSET },
  gap: { justifyContent: 'center', paddingLeft: TEXT_INSET },
  stop: { flexDirection: 'row', alignItems: 'center' },
  date: { width: DATE_WIDTH, alignItems: 'flex-end' },
  nodeColumn: { width: NODE_WIDTH, alignItems: 'center' },
  node: { width: NODE + NODE_RING * 2, height: NODE + NODE_RING * 2, borderRadius: NODE, borderWidth: NODE_RING },
  plan: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingLeft: 10, paddingRight: 14, borderRadius: 22 },
  facts: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 },
  name: { flexShrink: 1 },
  tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: radii.pill },
  amount: { alignItems: 'flex-end', marginLeft: 'auto' },
  none: { paddingLeft: 4, paddingVertical: 8 },
  stopped: { gap: 8 },
  stoppedTitle: { paddingLeft: 4 },
  dashed: { borderWidth: 1.5, borderStyle: 'dashed' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
