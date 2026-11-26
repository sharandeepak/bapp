// Settings > UPI apps (SPEC.md section 8): pick apps, drag to reorder, and choose the default.
// Rows match onboarding `onb-3`; the default picker is the `pay-apps` logo row.
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InfoIcon } from '@/components/icons';
import { ErrorState, LoadingState } from '@/components/states';
import { UpiAppPicker, UpiAppRow } from '@/components/upi-app';
import { useUpiAppSettings } from '@/hooks/use-upi-apps';
import type { UpiAppId } from '@/types/settings';
import { useTheme } from '@/theme';

import { ReorderList } from './reorder-list';
import { SubScreenHeader } from './rows';

/** UpiAppRow: 12 padding above and below a 44 row. */
export const UPI_ROW_HEIGHT = 68;

export function UpiAppSettings() {
  const { colors, type, spacing, radii } = useTheme();
  const insets = useSafeAreaInsets();
  const { state, editor, saveState, retrySave, retry } = useUpiAppSettings();

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="upi-apps-settings-screen">
      <SubScreenHeader title="UPI apps" />
      <ScrollView contentContainerStyle={{ padding: spacing.gutter, paddingBottom: spacing.gutter + insets.bottom, gap: spacing.sectionGap }}>
        <Text style={[type.body, { color: colors.textMuted }]}>Pick the apps you pay with. Hold one and drag to reorder.</Text>
        {state.status === 'loading' ? (
          <LoadingState rows={5} />
        ) : state.status === 'error' ? (
          <ErrorState title="Couldn't load your apps" line={state.error.message} onRetry={retry} />
        ) : (
          <>
            <View style={[styles.card, { backgroundColor: colors.card, borderRadius: radii.card }]}>
              <ReorderList
                items={state.rows}
                keyOf={(row) => row.id}
                rowHeight={UPI_ROW_HEIGHT}
                onDragStart={editor.dragStart}
                onMove={(id, to) => editor.move(id as UpiAppId, to)}
                renderItem={(row, index, guard) => (
                  <UpiAppRow
                    app={row}
                    checked={row.picked}
                    isDefault={row.isDefault}
                    onToggle={guard(() => editor.toggle(row.id))}
                    onDragStart={noop}
                    onMove={(direction) => editor.move(row.id, index + (direction === 'up' ? -1 : 1))}
                    testID={`upi-app-${row.id}`}
                  />
                )}
              />
            </View>
            {saveState.status === 'error' ? (
              <ErrorState bare title="Couldn't save" line={saveState.error.message} onRetry={() => void retrySave()} />
            ) : null}
            <View style={styles.section}>
              <Text accessibilityRole="header" style={[type.label, styles.sectionTitle, { color: colors.textMuted }]}>
                Default app
              </Text>
              {state.rows.some((row) => row.picked) ? (
                <View style={[styles.pickerCard, { backgroundColor: colors.card, borderRadius: radii.card }]}>
                  <UpiAppPicker
                    apps={state.rows.filter((row) => row.picked)}
                    selectedId={state.rows.find((row) => row.isDefault)?.id ?? ''}
                    onSelect={(id) => editor.makePreferred(id as UpiAppId)}
                  />
                </View>
              ) : (
                <View style={styles.note}>
                  <InfoIcon color={colors.textMuted} size={16} />
                  <Text style={[type.label, styles.noteText, { color: colors.textMuted }]}>
                    Pick an app above. With none, Pay asks you to open your UPI app yourself.
                  </Text>
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const noop = () => undefined;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  card: { paddingLeft: 8, paddingRight: 16, paddingVertical: 4 },
  pickerCard: { padding: 20 },
  section: { gap: 8 },
  sectionTitle: { paddingLeft: 4 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 4 },
  noteText: { flex: 1 },
});
