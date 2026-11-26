import { useState } from 'react';

import { monthYear, rangeLabel, shortDay } from '@/lib/labels';
import { dayKeyOf, nextPeriodKey, periodKeyOf, previousPeriodKey } from '@/lib/period';
import type { DateRange } from '@/services/ledger-service';
import type { EntryDirection } from '@/types/ledger';

import { dateRangeLabel } from './entry-view';
import { useHaptics } from './use-haptics';

/** Same names as the DateRangeSheet component's presets. */
export type RangePreset = 'thisMonth' | 'lastMonth' | 'last3Months' | 'custom';

const TO_PRESET: Record<DateRange['preset'], RangePreset> = {
  'this-month': 'thisMonth',
  'last-month': 'lastMonth',
  'last-3-months': 'last3Months',
  custom: 'custom',
};
const FROM_PRESET: Record<Exclude<RangePreset, 'custom'>, DateRange> = {
  thisMonth: { preset: 'this-month' },
  lastMonth: { preset: 'last-month' },
  last3Months: { preset: 'last-3-months' },
};

export const DIRECTION_OPTIONS: readonly { value: EntryDirection; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'in', label: 'Money in' },
  { value: 'out', label: 'Money out' },
];

/**
 * SPEC.md F4 filter bar, shared by Wallet detail and Activity: direction, date range (This month by
 * default) and the date sheet with its custom-range calendar. Fires the selection haptic on each
 * pick and the light impact when the sheet opens (SPEC.md section 9).
 */
export function useEntryFilter() {
  const haptics = useHaptics();
  const [direction, setDirectionState] = useState<EntryDirection>('all');
  const [range, setRange] = useState<DateRange>({ preset: 'this-month' });
  const [sheet, setSheet] = useState<'closed' | 'presets' | 'calendar'>('closed');
  const todayKey = dayKeyOf(new Date().toISOString());
  const currentMonth = todayKey.slice(0, 7);
  const [monthKey, setMonthKey] = useState(currentMonth);
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);

  const setDirection = (value: EntryDirection) => {
    if (value === direction) return;
    haptics.selection();
    setDirectionState(value);
  };

  const openSheet = () => {
    haptics.impact('light');
    setSheet('presets');
  };

  const onPresetPress = (preset: RangePreset) => {
    haptics.selection();
    if (preset === 'custom') {
      const from = range.preset === 'custom' ? range.from : null;
      setStart(from);
      setEnd(range.preset === 'custom' ? range.to : null);
      setMonthKey(from ? periodKeyOf(new Date(`${from}T12:00:00`).toISOString()) : currentMonth);
      setSheet('calendar');
      return;
    }
    setRange(FROM_PRESET[preset]);
    setSheet('closed');
  };

  const onDayPress = (day: string) => {
    if (day > todayKey) return;
    haptics.selection();
    if (!start || end) {
      setStart(day);
      setEnd(null);
    } else if (day < start) {
      setEnd(start);
      setStart(day);
    } else {
      setEnd(day);
    }
  };

  const onApply = () => {
    if (!start) return;
    haptics.impact('light');
    setRange({ preset: 'custom', from: start, to: end ?? start });
    setSheet('closed');
  };

  const applyLabel = start ? `Show ${rangeLabel(start, end ?? start)}` : 'Pick two days';

  return {
    direction,
    setDirection,
    range,
    rangeLabel: dateRangeLabel(range),
    /** Changes whenever the filter does, to key the list crossfade. */
    key: `${direction}:${JSON.stringify(range)}`,
    openSheet,
    /** Props for the DateRangeSheet component. */
    sheet: {
      isPresented: sheet !== 'closed',
      onDismiss: () => setSheet('closed'),
      view: sheet === 'calendar' ? ('calendar' as const) : ('presets' as const),
      preset: TO_PRESET[range.preset],
      onPresetPress,
      monthKey,
      monthLabel: monthYear(monthKey),
      start,
      end,
      todayKey,
      startLabel: start ? shortDay(start) : '',
      endLabel: end ? shortDay(end) : '',
      applyLabel,
      canApply: start !== null,
      canGoNext: monthKey < currentMonth,
      onPrevMonth: () => setMonthKey((key) => previousPeriodKey(key)),
      onNextMonth: () => setMonthKey((key) => (key < currentMonth ? nextPeriodKey(key) : key)),
      onDayPress,
      onApply,
    },
  };
}
