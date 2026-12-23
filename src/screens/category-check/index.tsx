// Settings > Payment detection > Background checks > Category check (SPEC.md section 8): how well
// bapp recognises the shops in the last 30 days of bank SMS. You mark the wrong ones; the numbers
// stay on this screen and are gone when it closes. A FlatList, because a month can hold many shops.
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { CheckboxBox } from '@/components/checkbox';
import { InfoIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { type CheckNumber, type CheckRow, useCategoryCheck } from '@/hooks/use-category-check';
import { useHaptics } from '@/hooks/use-haptics';
import { useScrollColumn, useTheme } from '@/theme';

import { SubScreenHeader } from '../settings/rows';

const INTRO = 'How well bapp knows the shops in your last 30 days of bank SMS. Tap the ones with a wrong category. Nothing is saved, and nothing leaves this phone.';

export function CategoryCheck() {
  const { colors, spacing, radii } = useTheme();
  const column = useScrollColumn();
  const haptics = useHaptics();
  const { state, retry, toggleWrong } = useCategoryCheck();
  const view = state.status === 'ready' && state.data.status === 'ready' ? state.data : null;

  const intro = (
    <AppText variant="body" style={{ color: colors.textDetail }}>
      {INTRO}
    </AppText>
  );

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="category-check-screen">
      <SubScreenHeader title="Category check" />
      {view ? (
        <FlatList
          data={view.rows}
          keyExtractor={(row) => row.key}
          contentContainerStyle={column}
          ListHeaderComponent={
            <View style={{ gap: spacing.cardGap, paddingBottom: spacing.cardGap }}>
              {intro}
              {view.note ? (
                <AppText variant="label" accessibilityLiveRegion="polite" style={{ color: colors.textDetail }} testID="category-check-note">
                  {view.note}
                </AppText>
              ) : null}
              <View style={[styles.numbers, { backgroundColor: colors.card, borderRadius: radii.card }]}>
                {view.numbers.map((n) => (
                  <NumberRow key={n.key} number={n} />
                ))}
              </View>
            </View>
          }
          ListEmptyComponent={<EmptyState title="No UPI payments found" line="Your bank messages show no payments in the last 30 days." neutralIcon testID="category-check-empty" />}
          renderItem={({ item, index }) => (
            <ShopRow
              row={item}
              first={index === 0}
              last={index === view.rows.length - 1}
              onPress={() => {
                void haptics.selection();
                toggleWrong(item.key);
              }}
            />
          )}
          testID="category-check-list"
        />
      ) : (
        <ScrollView contentContainerStyle={[column, { gap: spacing.cardGap }]}>
          {intro}
          {state.status === 'loading' ? <LoadingState rows={4} /> : null}
          {state.status === 'error' ? <ErrorState title="Couldn't read your SMS" line={state.error.message} onRetry={retry} testID="category-check-error" /> : null}
          {state.status === 'ready' ? (
            <EmptyState title="Bank SMS is off" line="Turn on Read bank SMS in Payment detection, then come back." icon={InfoIcon} neutralIcon testID="category-check-off" />
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

function NumberRow({ number }: { number: CheckNumber }) {
  const { colors } = useTheme();
  return (
    <View style={styles.number} accessible accessibilityLabel={`${number.label}, ${number.text}. ${number.detail}`} testID={`check-${number.key}`}>
      <View style={styles.grow}>
        <AppText variant="body" style={{ color: colors.text }}>
          {number.label}
        </AppText>
        <AppText variant="label" style={{ color: colors.textDetail }}>
          {number.detail}
        </AppText>
      </View>
      <AppText variant="amount" style={{ color: colors.text }}>
        {number.text}
      </AppText>
    </View>
  );
}

/** One shop in the grouped card. A shop with no category has nothing to mark. */
function ShopRow({ row, first, last, onPress }: { row: CheckRow; first: boolean; last: boolean; onPress: () => void }) {
  const { colors, radii, size, reduceMotion } = useTheme();
  const corner = { top: first ? radii.card : 0, bottom: last ? radii.card : 0 };
  const card = {
    backgroundColor: colors.card,
    borderTopLeftRadius: corner.top,
    borderTopRightRadius: corner.top,
    borderBottomLeftRadius: corner.bottom,
    borderBottomRightRadius: corner.bottom,
  };
  const body = (
    <View style={[styles.rowInner, { minHeight: size.minTouch + 12, borderBottomColor: colors.hairline, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth * 2 }]}>
      <View style={styles.grow}>
        <AppText variant="body" style={{ color: colors.text }} numberOfLines={1}>
          {row.label}
        </AppText>
        <AppText variant="label" style={{ color: row.wrong ? colors.dangerInk : colors.textDetail }}>
          {row.detail}
        </AppText>
      </View>
      <AppText variant="body" style={{ color: colors.textDetail }}>
        {row.amountLabel}
      </AppText>
      {row.canMark ? <CheckboxBox checked={row.wrong} boxSize={22} animate={!reduceMotion} /> : <View style={styles.noBox} />}
    </View>
  );
  if (!row.canMark) {
    return (
      <View style={[styles.row, card]} accessible accessibilityLabel={`${row.label}, ${row.detail}, ${row.amountLabel}`}>
        {body}
      </View>
    );
  }
  return (
    <PressScale
      accessibilityRole="checkbox"
      aria-checked={row.wrong}
      accessibilityLabel={`${row.label}, ${row.detail}, ${row.amountLabel}. Wrong category`}
      onPress={onPress}
      testID={`check-shop-${row.key}`}
      style={[styles.row, card]}
    >
      {body}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  numbers: { paddingHorizontal: 16, paddingVertical: 12 },
  number: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  grow: { flex: 1, minWidth: 0 },
  row: { paddingHorizontal: 16 },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  noBox: { width: 22 },
});
