// The soonest plan that still needs an answer (design "Up next card"): the days left at 84 pt with
// "Keep it" and "I cancelled it", or one row on the Month and Spend views. Amber is a trial, any
// other plan takes its own accent. The card and its buttons are siblings, so none sits in another.
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { AccentFill } from '@/components/accent-fill';
import { AppText } from '@/components/app-text';
import { ChevronRightIcon } from '@/components/icons';
import { InitialsBadge } from '@/components/initials-badge';
import { PressScale } from '@/components/press-scale';
import type { SubscriptionCard } from '@/hooks/subscription-view';
import { fontFamily, fontScaleCap, radii, tint, type, useTheme } from '@/theme';

import { BellIcon } from '../settings/icons';

type CardProps = {
  card: SubscriptionCard;
  missed: string | null;
  busy: boolean;
  onOpen: (id: string) => void;
  onKeep: (card: SubscriptionCard) => void;
  onCancel: (card: SubscriptionCard) => void;
};

const SOFT = 0.74;
/** Text on a tinted panel: softer than `text`, still over 4.5:1. */
export const PANEL_INK = 0.8;

export function UpNextCard({ card, missed, busy, onOpen, onKeep, onCancel }: CardProps) {
  const { colors } = useTheme();
  return (
    <View testID="up-next" style={[styles.card, { backgroundColor: colors.card }]}>
      <AccentFill color={card.trial ? colors.warning : colors.wallet[card.accent]} />
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={[missed, `${card.name}, ${card.date}, ${[card.count.num, card.count.unit, card.line].filter(Boolean).join(' ')}`].filter(Boolean).join(' ')}
        accessibilityHint="Opens the subscription"
        onPress={() => onOpen(card.id)}
        testID="up-next-open"
      >
        {missed ? (
          <View style={[styles.missed, { backgroundColor: tint(colors.card, SOFT) }]}>
            <BellIcon color={colors.text} size={16} />
            <AppText variant="body" style={[styles.grow, { color: colors.text }]}>
              {missed}
            </AppText>
          </View>
        ) : null}
        <View style={styles.top}>
          <InitialsBadge initials={card.initials} accent={card.accent} onPanel />
          {/* A long name or a large font moves the date under the name instead of cutting the name. */}
          <View style={styles.names}>
            <AppText variant="screenTitle" style={[styles.shrink, { color: colors.text }]} numberOfLines={2}>
              {card.name}
            </AppText>
            <AppText variant="secondaryPill" style={{ color: colors.text }}>
              {card.date}
            </AppText>
          </View>
        </View>
        <View style={styles.count}>
          <AppText variant={card.count.unit ? 'countdown' : 'countdownWord'} style={{ color: colors.text }}>
            {card.count.num}
          </AppText>
          {card.count.unit ? (
            <AppText variant="countdownUnit" style={{ color: colors.text }}>
              {card.count.unit}
            </AppText>
          ) : null}
        </View>
        <AppText variant="body" style={{ color: tint(colors.text, PANEL_INK) }}>
          {card.line}
        </AppText>
      </PressScale>
      <View style={styles.answers}>
        <AnswerPill label="Keep it" onPress={() => onKeep(card)} disabled={busy} testID="up-next-keep" />
        <AnswerPill label="I cancelled it" ink onPress={() => onCancel(card)} disabled={busy} testID="up-next-cancel" />
      </View>
    </View>
  );
}

type AnswerProps = { label: string; ink?: boolean; tall?: boolean; disabled?: boolean; onPress: () => void; testID?: string };

/** Room for one letter of a label at font scale 1, a little over the average. */
const LETTER = 7.6;
const PILL_PADDING = 16;
const DISABLED = 0.5;

/** One of the two answers. They share a row, the longer label wider, and stack when the text is large. */
export function AnswerPill({ label, ink, tall, disabled, onPress, testID }: AnswerProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const flexBasis = 2 * PILL_PADDING + Math.ceil(label.length * LETTER * fontScaleCap(type.primaryPill.maxScale, fontScale));
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      containerStyle={{ flexGrow: 1, flexBasis }}
      style={[styles.pill, { minHeight: tall ? 56 : 52, opacity: disabled ? DISABLED : 1, backgroundColor: ink ? colors.ink : tall ? colors.card : tint(colors.card, SOFT) }]}
    >
      <AppText variant="primaryPill" style={{ color: ink ? colors.onInk : colors.text }} numberOfLines={1}>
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
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`Up next: ${card.name}, ${card.when}, ${card.short}`}
      onPress={() => onOpen(card.id)}
      testID="up-next-row"
      style={[styles.row, { backgroundColor: colors.card }]}
    >
      <AccentFill color={card.trial ? colors.warning : colors.wallet[card.accent]} />
      {/* With large text the words move under the count. */}
      <View style={styles.rowFacts}>
        <View style={styles.rowCount}>
          <AppText variant="figureSmall" style={{ color: colors.text }}>
            {card.count.num}
          </AppText>
          <AppText variant="body" style={{ fontFamily: fontFamily.medium, color: colors.text }}>
            {card.count.unit}
          </AppText>
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: Math.ceil(ROW_TEXT * fontScaleCap(type.body.maxScale, fontScale)) }}>
          <AppText variant="cardTitle" style={{ color: colors.text }} numberOfLines={2}>
            {card.trial ? `${card.name} trial` : card.name}
          </AppText>
          <AppText variant="body" style={{ color: tint(colors.text, PANEL_INK) }}>
            {card.short}
          </AppText>
        </View>
      </View>
      <View style={[styles.chevron, { backgroundColor: tint(colors.card, SOFT) }]}>
        <ChevronRightIcon color={colors.text} size={18} />
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  card: { borderRadius: 32, padding: 20, overflow: 'hidden' },
  missed: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: -4, marginTop: -4, marginBottom: 16, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 16 },
  names: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 10 },
  shrink: { flexShrink: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  count: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8, marginTop: 6 },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 20 },
  pill: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: PILL_PADDING, paddingVertical: 8, borderRadius: radii.pill },
  row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingLeft: 18, paddingRight: 14, borderRadius: radii.card, overflow: 'hidden' },
  rowFacts: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14 },
  rowCount: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  chevron: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
