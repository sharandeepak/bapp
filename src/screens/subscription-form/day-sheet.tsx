// Picks one day from today on, for the next charge or the end of a trial. A trial also gets its
// usual lengths. Custom-built: the @expo/ui date picker draws nothing on web, and the range sheet's
// calendar stops at today.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { IconButton } from '@/components/button';
import { WalletChip } from '@/components/chips';
import { monthCells, WEEKDAYS } from '@/components/date-range-sheet';
import { BackIcon, ChevronRightIcon } from '@/components/icons';
import { CirclePressable } from '@/components/press-scale';
import { Sheet, SheetScroll } from '@/components/sheet';
import { useDayPicker } from '@/hooks/use-subscription-editor';
import { fontFamily, radii, useTheme } from '@/theme';

const CELL = 44;

type Props = { isPresented: boolean; title: string; trial: boolean; value: string | null; onDismiss: () => void; onPick: (day: string) => void };

export function DaySheet({ isPresented, title, trial, value, onDismiss, onPick }: Props) {
  return (
    <Sheet isPresented={isPresented} onDismiss={onDismiss} title={title} testID="day-sheet">
      <SheetScroll share={0.7}>
        <DayGrid trial={trial} value={value} onPick={onPick} />
      </SheetScroll>
    </Sheet>
  );
}

function DayGrid({ trial, value, onPick }: Pick<Props, 'trial' | 'value' | 'onPick'>) {
  const { colors } = useTheme();
  const picker = useDayPicker(value);
  const [width, setWidth] = useState(0);
  const cell = width > 0 ? Math.min(CELL, Math.floor(width / 7)) : CELL;

  return (
    <View style={styles.root}>
      {trial ? (
        <View style={styles.chips}>
          {picker.trials.map((t) => (
            <WalletChip large key={t.day} name={t.label} surface="card" selected={t.day === value} onPress={() => onPick(t.day)} testID={`trial-${t.label}`} />
          ))}
        </View>
      ) : null}
      <View style={styles.head}>
        <IconButton icon={BackIcon} accessibilityLabel="Previous month" surface="card" compact disabled={!picker.back} onPress={() => picker.back?.()} />
        <AppText variant="subsTextStrong" accessibilityRole="header" accessibilityLiveRegion="polite" style={{ color: colors.text }}>
          {picker.title}
        </AppText>
        <IconButton icon={ChevronRightIcon} accessibilityLabel="Next month" surface="card" compact disabled={!picker.next} onPress={() => picker.next?.()} testID="day-next-month" />
      </View>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        <View style={[styles.grid, { width: cell * 7 }]}>
          {/* Single letters read badly aloud; each day's own label names the date. */}
          {WEEKDAYS.map((weekday, i) => (
            <AppText key={`${weekday}${i}`} variant="subsCaption" accessibilityElementsHidden importantForAccessibility="no" style={[styles.weekday, { width: cell, color: colors.textMuted }]}>
              {weekday}
            </AppText>
          ))}
          {monthCells(picker.month).map((date, i) => {
            if (!date) return <View key={`blank${i}`} style={{ width: cell, height: cell }} />;
            const past = date.key < picker.first;
            const picked = date.key === value;
            return (
              <CirclePressable
                key={date.key}
                accessibilityRole="button"
                accessibilityLabel={picker.labelOf(date.key)}
                aria-selected={picked}
                aria-disabled={past}
                disabled={past}
                onPress={() => onPick(date.key)}
                testID={`day-${date.key}`}
                style={[styles.day, { width: cell, height: cell, backgroundColor: picked ? colors.ink : 'transparent' }]}
              >
                <AppText variant="subsText" maxFontSizeMultiplier={1} style={{ fontFamily: picked || date.key === picker.first ? fontFamily.semiBold : fontFamily.regular, color: picked ? colors.onInk : past ? colors.textMuted : colors.text }}>
                  {date.day}
                </AppText>
              </CirclePressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'center' },
  weekday: { textAlign: 'center', lineHeight: 28 },
  day: { borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
});
