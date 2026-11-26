// Date range sheet from `detail-filter` and `detail-range`: "Show entries from" with This
// month, Last month, Last 3 months and Custom; Custom swaps to a month calendar with the range
// in ink (end circles, a 10% ink band between), the two picked days and an Apply pill.
// Custom-built: @expo/ui has a single-date picker, not a range, so the calendar is a grid.
// The screen owns the range: it receives day presses and passes back start, end and labels.
import { StyleSheet, Text, View } from 'react-native';

import { IconButton, PrimaryPill } from '@/components/button';
import { BackIcon, CheckIcon, ChevronRightIcon } from '@/components/icons';
import { CirclePressable, PressScale } from '@/components/press-scale';
import { Sheet } from '@/components/sheet';
import { fontFamily, tint, useTheme } from '@/theme';

export type DateRangePreset = 'thisMonth' | 'lastMonth' | 'last3Months' | 'custom';

const PRESETS: { value: DateRangePreset; label: string }[] = [
  { value: 'thisMonth', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'last3Months', label: 'Last 3 months' },
  { value: 'custom', label: 'Custom' },
];

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const BAND_ALPHA = 0.1;
const DAY = 40;
const CELL = 44;
/** The 40 day circle keeps a 44 touch target. */
const DAY_SLOP = (CELL - DAY) / 2;

type PresetsProps = {
  preset: DateRangePreset;
  onPresetPress: (preset: DateRangePreset) => void;
};

/** The four range rows in a cardAlt group; the selected one has an ink check. */
export function DateRangePresets({ preset, onPresetPress }: PresetsProps) {
  const { colors, type, radii } = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={[styles.group, { borderRadius: radii.tile, backgroundColor: colors.cardAlt }]}>
      {PRESETS.map((option) => {
        const selected = option.value === preset;
        return (
          <PressScale
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            aria-checked={selected}
            onPress={() => onPresetPress(option.value)}
            style={styles.presetRow}
          >
            <Text style={[type.body, { color: colors.text }]}>{option.label}</Text>
            {selected ? (
              <View style={[styles.check, { backgroundColor: colors.ink }]}>
                <CheckIcon color={colors.onInk} size={14} />
              </View>
            ) : null}
          </PressScale>
        );
      })}
    </View>
  );
}

export type RangeCalendarProps = {
  /** "2026-11". */
  monthKey: string;
  /** "November 2026". */
  monthLabel: string;
  /** Picked days as "2026-11-10". `end` is unset while the person picks the second day. */
  start?: string | null;
  end?: string | null;
  /** Days after today are muted and cannot be picked. */
  todayKey: string;
  /** "10 Nov", "20 Nov". Empty strings show "Start" and "End". */
  startLabel: string;
  endLabel: string;
  /** "Show 10 – 20 Nov". */
  applyLabel: string;
  canApply: boolean;
  canGoNext: boolean;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onDayPress: (dayKey: string) => void;
  onApply: () => void;
};

/** Month grid for the custom range. Weeks start on Monday. */
export function RangeCalendar({
  monthKey,
  monthLabel,
  start,
  end,
  todayKey,
  startLabel,
  endLabel,
  applyLabel,
  canApply,
  canGoNext,
  onPrevMonth,
  onNextMonth,
  onDayPress,
  onApply,
}: RangeCalendarProps) {
  const { colors, type, radii } = useTheme();
  const cells = monthCells(monthKey);
  const band = tint(colors.ink, BAND_ALPHA);
  const last = end ?? start;

  return (
    <View style={styles.calendar}>
      <View style={styles.monthRow}>
        <IconButton icon={BackIcon} accessibilityLabel="Previous month" surface="card" compact onPress={onPrevMonth} />
        <Text accessibilityRole="header" style={[type.cardTitle, { color: colors.text }]}>
          {monthLabel}
        </Text>
        <IconButton icon={ChevronRightIcon} accessibilityLabel="Next month" surface="card" compact disabled={!canGoNext} onPress={onNextMonth} />
      </View>

      <View style={styles.grid}>
        {/* Single letters read badly aloud; each day's own label names the date. */}
        {WEEKDAYS.map((day, i) => (
          <Text
            key={`${day}${i}`}
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={[type.label, styles.weekday, { color: colors.textMuted }]}
          >
            {day}
          </Text>
        ))}
        {cells.map((cell, i) => {
          if (!cell) return <View key={`blank${i}`} style={styles.cell} />;
          const isStart = cell.key === start;
          const isEnd = cell.key === last;
          const isEdge = isStart || isEnd;
          const inRange = !!start && !!end && start !== end && cell.key > start && cell.key < end;
          const future = cell.key > todayKey;
          const isToday = cell.key === todayKey;
          const hasBand = !!start && !!end && start !== end;
          return (
            <View key={cell.key} style={styles.cell}>
              {inRange ? <View style={[StyleSheet.absoluteFill, { backgroundColor: band }]} /> : null}
              {hasBand && isStart ? <View style={[styles.halfRight, { backgroundColor: band }]} /> : null}
              {hasBand && isEnd ? <View style={[styles.halfLeft, { backgroundColor: band }]} /> : null}
              <CirclePressable
                accessibilityRole="button"
                accessibilityLabel={`${cell.day} ${monthLabel}`}
                aria-selected={isEdge || inRange}
                aria-disabled={future}
                disabled={future}
                onPress={() => onDayPress(cell.key)}
                hitSlop={DAY_SLOP}
                style={[styles.day, { borderRadius: radii.pill, backgroundColor: isEdge ? colors.ink : 'transparent' }]}
              >
                <Text
                  style={[
                    type.body,
                    {
                      lineHeight: 20,
                      fontFamily: isEdge || isToday ? fontFamily.medium : fontFamily.regular,
                      color: isEdge ? colors.onInk : future ? colors.textMuted : colors.text,
                    },
                  ]}
                >
                  {cell.day}
                </Text>
              </CirclePressable>
            </View>
          );
        })}
      </View>

      <View style={styles.picked}>
        <PickedDay label={startLabel || 'Start'} muted={!startLabel} />
        <PickedDay label={endLabel || 'End'} muted={!endLabel} />
      </View>
      <PrimaryPill label={applyLabel} onPress={onApply} disabled={!canApply} />
    </View>
  );
}

function PickedDay({ label, muted }: { label: string; muted: boolean }) {
  const { colors, type, radii } = useTheme();
  return (
    <View style={[styles.pickedDay, { borderRadius: radii.pill, backgroundColor: colors.cardAlt }]}>
      <Text style={[type.label, { fontFamily: fontFamily.medium, color: muted ? colors.textMuted : colors.text }]}>{label}</Text>
    </View>
  );
}

type SheetProps = {
  isPresented: boolean;
  onDismiss: () => void;
  /** `presets` lists the ranges; `calendar` shows the custom range grid. */
  view: 'presets' | 'calendar';
} & PresetsProps &
  RangeCalendarProps;

export function DateRangeSheet({ isPresented, onDismiss, view, preset, onPresetPress, ...calendar }: SheetProps) {
  return (
    <Sheet isPresented={isPresented} onDismiss={onDismiss} title={view === 'presets' ? 'Show entries from' : undefined}>
      {view === 'presets' ? <DateRangePresets preset={preset} onPresetPress={onPresetPress} /> : <RangeCalendar {...calendar} />}
    </Sheet>
  );
}

/** Day cells for a month, with leading blanks so the 1st falls on its weekday (Monday first). */
function monthCells(monthKey: string): ({ day: number; key: string } | null)[] {
  const [year, month] = monthKey.split('-').map(Number);
  const firstWeekday = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: ({ day: number; key: string } | null)[] = Array.from({ length: firstWeekday }, () => null);
  for (let day = 1; day <= days; day++) {
    cells.push({ day, key: `${monthKey}-${String(day).padStart(2, '0')}` });
  }
  return cells;
}

const styles = StyleSheet.create({
  group: { paddingHorizontal: 16, paddingVertical: 4 },
  presetRow: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  check: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  calendar: { gap: 16 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', lineHeight: 32 },
  cell: { width: `${100 / 7}%`, height: CELL, alignItems: 'center', justifyContent: 'center' },
  halfRight: { position: 'absolute', top: 0, bottom: 0, left: '50%', right: 0 },
  halfLeft: { position: 'absolute', top: 0, bottom: 0, left: 0, right: '50%' },
  day: { width: DAY, height: DAY, alignItems: 'center', justifyContent: 'center' },
  picked: { flexDirection: 'row', gap: 8 },
  pickedDay: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center' },
});
