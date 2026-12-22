// The reminders of one plan, or the default ones in Settings: each with Remove, then a day and a
// time to add another. Every change applies at once; Done closes the sheet. Times are chips on the
// hour, because the @expo/ui time picker draws nothing on web.
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { IconButton, PrimaryPill, SecondaryPill } from '@/components/button';
import { WalletChip } from '@/components/chips';
import { CloseIcon, PlusIcon } from '@/components/icons';
import { Sheet, SheetScroll } from '@/components/sheet';
import { useHaptics } from '@/hooks/use-haptics';
import { useReminderPicker } from '@/hooks/use-subscription-editor';
import { radii, useTheme } from '@/theme';
import type { ReminderOffset } from '@/types/subscriptions';

type Props = {
  isPresented: boolean;
  onDismiss: () => void;
  title?: string;
  value: ReminderOffset[];
  onChange: (value: ReminderOffset[]) => void;
  /** The last change is being saved: the next one waits, or it would be lost. */
  busy?: boolean;
  /** A change that could not be saved. */
  error?: string | null;
};

export function RemindersSheet({ isPresented, onDismiss, title = 'Reminders', value, onChange, busy = false, error }: Props) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const picker = useReminderPicker(value, (next) => {
    haptics.selection();
    onChange(next);
  });

  return (
    <Sheet isPresented={isPresented} onDismiss={onDismiss} title={title} subtitle="Before each charge. With no answer, bapp asks daily at 9:00 am." testID="reminders-sheet">
      <SheetScroll>
        <View style={[styles.group, { backgroundColor: colors.cardAlt }]}>
          {picker.rows.length === 0 ? (
            <AppText variant="subsText" style={[styles.none, { color: colors.textMuted }]}>
              No reminders. bapp stays silent before the charge.
            </AppText>
          ) : null}
          {picker.rows.map((row, i) => (
            <View key={row.key} style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: colors.hairline }]}>
              <AppText variant="subsText" style={[styles.grow, { color: colors.text }]}>
                {row.label}
              </AppText>
              <IconButton icon={CloseIcon} compact surface="canvas" iconSize={18} accessibilityLabel={`Remove ${row.label}`} onPress={row.remove} disabled={busy} />
            </View>
          ))}
        </View>
        {picker.full ? (
          <AppText variant="subsDetail" style={{ color: colors.textMuted }}>
            {picker.limitText}
          </AppText>
        ) : (
          <>
            <ChipRow label="Days before" options={picker.days} value={picker.daysBefore} onPick={picker.setDaysBefore} />
            <ChipRow label="Time" options={picker.times} value={picker.time} onPick={picker.setTime} />
            <SecondaryPill icon={PlusIcon} surface="card" label={picker.addLabel} onPress={picker.add} disabled={busy || picker.exists} testID="reminder-add" style={styles.add} />
          </>
        )}
      </SheetScroll>
      {error ? (
        <AppText variant="subsDetail" accessibilityRole="alert" style={{ color: colors.dangerInk }}>
          {error}
        </AppText>
      ) : null}
      <PrimaryPill large label="Done" onPress={onDismiss} testID="reminders-done" />
    </Sheet>
  );
}

type ChipRowProps<T> = { label: string; options: { value: T; label: string }[]; value: T; onPick: (value: T) => void };

function ChipRow<T extends string | number>({ label, options, value, onPick }: ChipRowProps<T>) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  return (
    <View style={styles.pick}>
      <AppText variant="subsDetail" style={[styles.pickLabel, { color: colors.textMuted }]}>
        {label}
      </AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
          {options.map((o) => (
            <WalletChip
              large
              key={o.value}
              name={o.label}
              surface="card"
              selected={o.value === value}
              onPress={() => {
                if (o.value === value) return;
                haptics.selection();
                onPick(o.value);
              }}
            />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  group: { borderRadius: radii.card, paddingLeft: 16, paddingRight: 8, paddingVertical: 4 },
  none: { paddingVertical: 14, paddingRight: 8 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pick: { gap: 8 },
  pickLabel: { paddingLeft: 4 },
  add: { maxWidth: '100%' },
  chips: { flexDirection: 'row', gap: 6, paddingVertical: 2 },
});
