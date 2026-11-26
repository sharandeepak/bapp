// Entries card pieces shared by Activity and Wallet detail: the day-grouped list flattened into
// card slices for FlatList, the row motion (rise 8 px, 30 ms stagger, first 8 rows) and the
// crossfade that replaces it when a filter changes (SPEC.md section 9).
import { type ReactNode, useEffect } from 'react';
import { ActivityIndicator, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { SecondaryPill } from '@/components/button';
import { DaySection } from '@/components/day-section';
import { EntryRow } from '@/components/entry-row';
import { Notch } from '@/components/shapes';
import type { DayGroup, EntryRowView } from '@/hooks/entry-view';
import { motion, useTheme } from '@/theme';

export type ListItem =
  | { type: 'header'; key: string; label: string; first: boolean; last: boolean; index: number }
  | { type: 'row'; key: string; row: EntryRowView; first: boolean; last: boolean; index: number };

/** One card holding every day: a header item per day, then its rows. */
export function toListItems(groups: DayGroup[]): ListItem[] {
  const items: ListItem[] = [];
  for (const group of groups) {
    items.push({ type: 'header', key: `day:${group.key}`, label: group.label, first: false, last: false, index: items.length });
    for (const row of group.rows) items.push({ type: 'row', key: row.id, row, first: false, last: false, index: items.length });
  }
  if (items.length > 0) {
    items[0].first = true;
    items[items.length - 1].last = true;
  }
  return items;
}

/**
 * Fades a list item in. `rise`: the first load, where the first 8 items fade and rise 8 px with a
 * 30 ms stagger and the rest show at once. Otherwise a filter change, where every item crossfades
 * together, so rows below the eighth do not pop in ahead of the rows above. Reduce Motion: 160 ms fade.
 */
export function RiseIn({ index, rise, children, style }: { index: number; rise: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { reduceMotion } = useTheme();
  const animate = !rise || index < motion.list.maxStaggered;
  const opacity = useSharedValue(animate ? 0 : 1);
  const offset = useSharedValue(animate && rise && !reduceMotion ? motion.list.rise : 0);

  useEffect(() => {
    if (!animate) return;
    if (reduceMotion) {
      opacity.set(withTiming(1, motion.reducedFade));
      return;
    }
    const timing = { duration: motion.duration.standard, easing: motion.easing.standard };
    const delay = rise ? index * motion.list.stagger : 0;
    opacity.set(withDelay(delay, withTiming(1, timing)));
    offset.set(withDelay(delay, withTiming(0, timing)));
  }, [animate, rise, index, reduceMotion, opacity, offset]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.get(), transform: [{ translateY: offset.get() }] }));
  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}

type ItemProps = {
  item: ListItem;
  rise: boolean;
  onPressRow: (row: EntryRowView) => void;
  /** The notch sits on the card's top edge when it follows another card. */
  notch?: boolean;
};

/** One slice of the entries card. The first slice carries the top corners, the last the bottom. */
export function EntryListItem({ item, rise, onPressRow, notch = true }: ItemProps) {
  const { colors, radii } = useTheme();
  const slice = [
    styles.slice,
    { backgroundColor: colors.card },
    item.first && { borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, paddingTop: 8 },
    item.last && { borderBottomLeftRadius: radii.card, borderBottomRightRadius: radii.card, paddingBottom: 10 },
  ];
  return (
    <View style={slice}>
      {item.first && notch ? <Notch /> : null}
      <RiseIn index={item.index} rise={rise}>
        {item.type === 'header' ? (
          <DaySection label={item.label} />
        ) : (
          <EntryRow
            leading={item.row.leading}
            title={item.row.title}
            meta={item.row.meta}
            amount={item.row.amount}
            direction={item.row.direction}
            tag={item.row.tag}
            onPress={() => onPressRow(item.row)}
            testID={`entry-row-${item.row.id}`}
          />
        )}
      </RiseIn>
    </View>
  );
}

/** Under the list: a spinner while the next page loads, or a retry when it failed. */
export function ListFooter({ loadingMore, failed, onRetry }: { loadingMore: boolean; failed: boolean; onRetry: () => void }) {
  const { colors } = useTheme();
  if (failed) {
    return (
      <View style={styles.footer}>
        <SecondaryPill label="Couldn't load more. Try again" onPress={onRetry} />
      </View>
    );
  }
  if (!loadingMore) return null;
  return (
    <View style={styles.footer}>
      <ActivityIndicator color={colors.textMuted} accessibilityLabel="Loading more entries" />
    </View>
  );
}

const styles = StyleSheet.create({
  slice: { paddingHorizontal: 20, position: 'relative' },
  footer: { paddingVertical: 16, alignItems: 'center' },
});
