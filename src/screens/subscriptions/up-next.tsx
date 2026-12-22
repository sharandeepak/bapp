// The soonest plan that still needs an answer (design "Up next card"): the days left at 84 pt with
// "Keep it" and "I cancelled it", or one row on the Month and Spend views. Amber is a trial, any
// other plan takes its own accent. The card and its buttons are siblings, so none sits in another.
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { ChevronRightIcon } from '@/components/icons';
import { InitialsBadge } from '@/components/initials-badge';
import { PressScale } from '@/components/press-scale';
import type { SubscriptionCard } from '@/hooks/subscription-view';
import { fontScaleCap, radii, tint, type, useTheme } from '@/theme';

import { BellIcon } from '../settings/icons';
import { Countdown, CountdownFill, PlanTag, useNameLines } from './countdown';

type CardProps = {
  card: SubscriptionCard;
  missed: string | null;
  busy: boolean;
  onOpen: (id: string) => void;
  onKeep: (card: SubscriptionCard) => void;
  onCancel: (card: SubscriptionCard) => void;
};

/** The card colour over the panel: the missed strip, the compact row's circle, and Keep it. */
const STRIP = 0.62;
const CIRCLE = 0.72;
const SOFT = 0.74;
/** Text on a tinted panel: the line under the count, and the smaller one of the compact row. */
export const PANEL_INK = 0.8;
const ROW_INK = 0.72;

export function UpNextCard({ card, missed, busy, onOpen, onKeep, onCancel }: CardProps) {
  const { colors } = useTheme();
  const lines = useNameLines();
  return (
    <View testID="up-next" style={[styles.card, { backgroundColor: colors.card }]}>
      <CountdownFill card={card} />
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={[missed, `${card.name}${card.priceUp ? ', price up' : ''}, ${card.date}, ${[card.count.num, card.count.unit, card.line].filter(Boolean).join(' ')}`].filter(Boolean).join(' ')}
        accessibilityHint="Opens the subscription"
        onPress={() => onOpen(card.id)}
        testID="up-next-open"
      >
        {missed ? (
          <View style={[styles.missed, { backgroundColor: tint(colors.card, STRIP) }]}>
            <BellIcon color={colors.text} size={16} />
            <AppText variant="subsDetail" style={[styles.grow, { color: colors.text }]}>
              {missed}
            </AppText>
          </View>
        ) : null}
        <View style={styles.top}>
          <InitialsBadge initials={card.initials} accent={card.accent} fontSize={14} onPanel />
          {/* A large font moves the date under the name. */}
          <View style={[styles.names, lines > 1 && styles.wrap]}>
            <AppText variant="subsName" style={[lines > 1 ? styles.shrink : styles.grow, { color: colors.text }]} numberOfLines={lines}>
              {card.name}
            </AppText>
            {card.priceUp ? <PlanTag large kind="priceUp" /> : null}
            <AppText variant="subsDetailStrong" style={{ color: colors.text }}>
              {card.date}
            </AppText>
          </View>
        </View>
        <View style={styles.count}>
          <Countdown count={card.count} />
        </View>
        <AppText variant="subsText" style={[styles.line, { color: tint(colors.text, PANEL_INK) }]}>
          {card.line}
        </AppText>
      </PressScale>
      <View style={styles.answers}>
        <AnswerPill label="Keep it" onPress={() => onKeep(card)} disabled={busy} testID="up-next-keep" />
        <AnswerPill label="I cancelled it" ink grow={1.3} onPress={() => onCancel(card)} disabled={busy} testID="up-next-cancel" />
      </View>
    </View>
  );
}

type AnswerProps = { label: string; ink?: boolean; /** On the canvas at the bottom of a screen: 56 high, with a shadow. */ tall?: boolean; /** In a card under some text: 48 high. */ low?: boolean; /** Its share of the row beside the other pill. */ grow?: number; disabled?: boolean; onPress: () => void; testID?: string };

/** Room for one letter of a label at font scale 1, a little over the average. */
const LETTER = 9;
const PILL_PADDING = 12;
const DISABLED = 0.5;

/** One of the two answers. They share a row, the longer label wider, and stack when a label would be cut. */
export function AnswerPill({ label, ink, tall, low, grow = 1, disabled, onPress, testID }: AnswerProps) {
  const { colors, shadows } = useTheme();
  const { fontScale } = useWindowDimensions();
  const minWidth = 2 * PILL_PADDING + Math.ceil(label.length * LETTER * fontScaleCap(type.subsPill.maxScale, fontScale));
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      containerStyle={{ flexGrow: grow, flexBasis: 0, minWidth }}
      style={[styles.pill, { minHeight: tall ? 56 : low ? 48 : 52, opacity: disabled ? DISABLED : 1, backgroundColor: ink ? colors.ink : tall ? colors.card : tint(colors.card, SOFT) }, tall && shadows.floating]}
    >
      <AppText variant={tall ? 'subsPill' : 'primaryPill'} style={{ color: ink ? colors.onInk : colors.text }} numberOfLines={1}>
        {label}
      </AppText>
    </PressScale>
  );
}

/** The least room for the words beside the count at font scale 1. */
const ROW_TEXT = 104;

export function UpNextRow({ card, onOpen }: { card: SubscriptionCard; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const lines = useNameLines();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`Up next: ${card.name}, ${card.when}, ${card.short}`}
      onPress={() => onOpen(card.id)}
      testID="up-next-row"
      style={[styles.row, { backgroundColor: colors.card }]}
    >
      <CountdownFill card={card} />
      {/* With large text the words move under the count. */}
      <View style={styles.rowFacts}>
        <View style={styles.rowCount}>
          <AppText variant="countdownSmall" style={{ color: colors.text }}>
            {card.count.num}
          </AppText>
          <AppText variant="subsDetailStrong" style={{ color: colors.text }}>
            {card.count.unit}
          </AppText>
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: Math.ceil(ROW_TEXT * fontScaleCap(type.subsDetail.maxScale, fontScale)) }}>
          <AppText variant="subsTextStrong" style={{ color: colors.text }} numberOfLines={lines}>
            {card.trial ? `${card.name} trial` : card.name}
          </AppText>
          <AppText variant="subsDetail" style={{ color: tint(colors.text, ROW_INK) }} numberOfLines={lines}>
            {card.short}
          </AppText>
        </View>
      </View>
      <View style={[styles.chevron, { backgroundColor: tint(colors.card, CIRCLE) }]}>
        <ChevronRightIcon color={colors.text} size={18} />
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  card: { borderRadius: 32, padding: 20, overflow: 'hidden' },
  missed: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: -4, marginTop: -4, marginBottom: 16, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 16 },
  names: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', columnGap: 10 },
  wrap: { flexWrap: 'wrap' },
  shrink: { flexShrink: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  count: { marginTop: 14 },
  line: { marginTop: 4 },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 20 },
  pill: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: PILL_PADDING, paddingVertical: 8, borderRadius: radii.pill },
  row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingLeft: 18, paddingRight: 14, borderRadius: radii.card, overflow: 'hidden' },
  rowFacts: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14 },
  rowCount: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  chevron: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
