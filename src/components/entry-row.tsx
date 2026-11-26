// Entry row from the design system ("entry rows") and the `detail` and `activity` lists: a
// 44 icon circle (emoji, merchant initials, or the success arrow for money in), title, meta
// line ("10:24 am, 26 Nov"), the amount ("+₹1,000" in green, "−₹200" out in danger ink) and an
// optional tag.
// Cancelled entries show the amount muted and struck through.
import { StyleSheet, Text, View } from 'react-native';

import { directedINR } from '@/components/format';
import { ArrowInIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { StatusTag, statusTagLabel } from '@/components/status-tag';
import type { Paise } from '@/types/ledger';
import { fontFamily, tint, tintAlpha, useTheme } from '@/theme';

export type EntryRowTag = 'pending' | 'notVerified' | 'verified' | 'cancelled' | 'overspend';

export type EntryLeading = { kind: 'emoji'; emoji: string } | { kind: 'initials'; initials: string } | { kind: 'moneyIn' };

type Props = {
  leading: EntryLeading;
  title: string;
  /** "10:24 am, 26 Nov", formatted by the hook. */
  meta: string;
  amount: Paise;
  direction: 'in' | 'out';
  tag?: EntryRowTag;
  onPress?: () => void;
  testID?: string;
};

const CIRCLE = 44;

export function EntryRow({ leading, title, meta, amount, direction, tag, onPress, testID }: Props) {
  const { colors, type } = useTheme();
  const cancelled = tag === 'cancelled';
  const amountText = directedINR(amount, direction);
  const amountColor = cancelled ? colors.textMuted : direction === 'in' ? colors.successInk : colors.dangerInk;
  const label = [title, meta, direction === 'in' ? `${amountText} in` : amountText, tag ? statusTagLabel(tag) : null].filter(Boolean).join(', ');

  const content = (
    <>
      <Leading leading={leading} />
      <View style={styles.middle}>
        <Text style={[type.body, { color: colors.text }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[type.label, { color: colors.textMuted }]} numberOfLines={1}>
          {meta}
        </Text>
      </View>
      <View style={styles.end}>
        <Text style={[type.amount, { color: amountColor }, cancelled && styles.struck]}>{amountText}</Text>
        {tag ? <StatusTag kind={tag} /> : null}
      </View>
    </>
  );

  // A row without an action is plain text to a screen reader, not a disabled button.
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label} testID={testID} style={styles.row}>
        {content}
      </View>
    );
  }

  return (
    <PressScale accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID={testID} style={styles.row}>
      {content}
    </PressScale>
  );
}

function Leading({ leading }: { leading: EntryLeading }) {
  const { colors, type } = useTheme();
  if (leading.kind === 'moneyIn') {
    return (
      <View style={[styles.circle, { backgroundColor: tint(colors.success, tintAlpha.successTag) }]}>
        <ArrowInIcon color={colors.successInk} size={22} />
      </View>
    );
  }
  return (
    <View style={[styles.circle, { backgroundColor: colors.cardAlt }]}>
      {leading.kind === 'emoji' ? (
        <Text style={styles.emoji}>{leading.emoji}</Text>
      ) : (
        <Text style={[type.label, { fontFamily: fontFamily.medium, color: colors.text }]}>{leading.initials}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 20, lineHeight: 24 },
  middle: { flex: 1, minWidth: 0 },
  end: { alignItems: 'flex-end', gap: 4 },
  struck: { textDecorationLine: 'line-through' },
});
