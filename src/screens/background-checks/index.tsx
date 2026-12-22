// Settings > Payment detection > Background checks (ticket 15 follow-up; SPEC.md section 8): whether
// bank email checks run with bapp closed. Today's fetch count, then the background log newest first,
// each line with its local time, and Clear. Lines hold counts and fixed words only. Up to 200 lines,
// so a FlatList: @expo/ui List renders every row natively and is meant for short, fixed groups.
import { router } from 'expo-router';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { SecondaryPill } from '@/components/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { type BackgroundLogRow, useBackgroundLog } from '@/hooks/use-background-log';
import { useHaptics } from '@/hooks/use-haptics';
import { useScrollColumn, useTheme } from '@/theme';

import { SubScreenHeader } from '../settings/rows';

const INTRO = 'What bapp did while closed. Each line keeps times and counts only, never email text or addresses.';

export function BackgroundChecks() {
  const { colors, spacing, radii } = useTheme();
  const column = useScrollColumn();
  const haptics = useHaptics();
  const log = useBackgroundLog();
  const { state } = log;
  const clearing = log.clearState.status === 'running';

  // SPEC.md section 9 haptics: a secondary button is impact light, a failed write is error.
  const onClear = async () => {
    haptics.impact('light');
    if ((await log.clear()) === undefined) haptics.notify('error');
  };

  const header = (
    <View style={{ gap: spacing.cardGap, paddingBottom: spacing.cardGap }}>
      <AppText variant="body" style={{ color: colors.textMuted }}>
        {INTRO}
      </AppText>
      {state.status === 'ready' ? (
        <View style={[styles.summary, { backgroundColor: colors.card, borderRadius: radii.card }]} testID="background-checks-today">
          {/* One stop for a screen reader: "Fetched today, 12" instead of the label and then the label again. */}
          <View style={styles.summaryText} accessible accessibilityLabel={`Fetched today, ${state.data.todayText}`}>
            <AppText variant="label" style={{ color: colors.textMuted }}>
              Fetched today
            </AppText>
            <AppText variant="amount" style={{ color: colors.text }}>
              {state.data.todayText}
            </AppText>
          </View>
          <SecondaryPill
            label={clearing ? 'Clearing…' : 'Clear'}
            surface="card"
            onPress={() => void onClear()}
            disabled={clearing || state.data.lines.length === 0}
            accessibilityLabel="Clear the background log"
            testID="background-checks-clear"
          />
        </View>
      ) : null}
      {log.clearState.status === 'error' ? (
        <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite">
          {"Couldn't clear the log. Try again."}
        </AppText>
      ) : null}
      <View style={[styles.summary, { backgroundColor: colors.card, borderRadius: radii.card }]}>
        <View style={styles.summaryText}>
          <AppText variant="body" style={{ color: colors.text }}>
            Category check
          </AppText>
          <AppText variant="label" style={{ color: colors.textMuted }}>
            How well bapp knows your shops
          </AppText>
        </View>
        <SecondaryPill
          label="Open"
          surface="card"
          onPress={() => {
            haptics.impact('light');
            router.push('/settings/category-check');
          }}
          accessibilityLabel="Open Category check"
          testID="category-check-open"
        />
      </View>
    </View>
  );

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="background-checks-screen">
      <SubScreenHeader title="Background checks" />
      {state.status === 'loading' ? (
        <ScrollView contentContainerStyle={column}>
          {header}
          <LoadingState rows={4} />
        </ScrollView>
      ) : state.status === 'error' ? (
        <ScrollView contentContainerStyle={column}>
          {header}
          <ErrorState title="Couldn't read the log" line={state.error.message} onRetry={log.retry} testID="background-checks-error" />
        </ScrollView>
      ) : (
        <FlatList
          data={state.data.lines}
          keyExtractor={(row) => row.key}
          contentContainerStyle={column}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <EmptyState
              title="No background checks yet"
              line="Lines appear here once bapp checks bank email with the app closed."
              neutralIcon
              testID="background-checks-empty"
            />
          }
          renderItem={({ item, index }) => <LogRow row={item} first={index === 0} last={index === state.data.lines.length - 1} />}
          testID="background-checks-list"
        />
      )}
    </View>
  );
}

/** One log line in the grouped card: local time over the event. The card's corners round on its first and last line. */
function LogRow({ row, first, last }: { row: BackgroundLogRow; first: boolean; last: boolean }) {
  const { colors, radii } = useTheme();
  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: colors.card,
          borderTopLeftRadius: first ? radii.card : 0,
          borderTopRightRadius: first ? radii.card : 0,
          borderBottomLeftRadius: last ? radii.card : 0,
          borderBottomRightRadius: last ? radii.card : 0,
          // 10 above and below each line's text, so the hairline sits midway between two lines.
          paddingTop: first ? 14 : 10,
          paddingBottom: last ? 14 : 0,
        },
      ]}
      accessible
      accessibilityLabel={`${row.time}. ${row.text}`}
    >
      <View style={[styles.rowInner, { borderBottomColor: colors.hairline, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth * 2, paddingBottom: last ? 0 : 10 }]}>
        <AppText variant="label" style={[styles.time, { color: colors.textMuted }]}>
          {row.time}
        </AppText>
        <AppText variant="body" style={{ color: colors.text }}>
          {row.text}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 20 },
  summaryText: { flex: 1, gap: 2 },
  row: { paddingHorizontal: 16 },
  rowInner: { gap: 2 },
  time: { fontVariant: ['tabular-nums'] },
});
