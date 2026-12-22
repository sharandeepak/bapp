// "Back up reminders in your calendar?" (design `subs-calendar`): the event as it will look, what
// syncs, and the calendar to use. Shown once after the first save, and from the switch in Settings.
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PrimaryPill, TextLink } from '@/components/button';
import { PressScale } from '@/components/press-scale';
import { LoadingState } from '@/components/states';
import { remindersText } from '@/hooks/subscription-view';
import { useHaptics } from '@/hooks/use-haptics';
import { calendarPreview } from '@/hooks/use-subscription-editor';
import { useCalendarBackup, useSubscriptions, useSubscriptionSettings } from '@/hooks/use-subscriptions';
import { radii, tint, useTheme } from '@/theme';
import type { DeviceCalendar } from '@/types/subscriptions';

import { BellIcon } from '../settings/icons';
import { SheetScreen, useLeaveOnce } from './sheet-screen';

export function AddToCalendar() {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const backup = useCalendarBackup();
  const leave = useLeaveOnce();
  const plans = useSubscriptions();
  const settings = useSubscriptionSettings();
  const [calendars, setCalendars] = useState<DeviceCalendar[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const reminders = settings.state.status === 'ready' ? remindersText(settings.state.data.reminders) : '';
  const event = calendarPreview(plans.state.status === 'ready' ? plans.state.data.live[0] : undefined, reminders);
  const failed = [backup.loadState, backup.saveState].find((s) => s.status === 'error');
  const busy = backup.loadState.status === 'running' || backup.saveState.status === 'running';
  // One step at a time. A second tap does nothing until the first one is done.
  const running = useRef(false);

  /** The first tap asks Android for access and lists the calendars; the next one saves. */
  const next = async () => {
    if (running.current) return;
    running.current = true;
    haptics.impact('light');
    await step();
    running.current = false;
  };
  const step = async () => {
    if (calendars === null) {
      const found = await backup.load();
      if (!found) haptics.notify('error');
      setCalendars(found ?? null);
      setPicked(found?.[0]?.id ?? null);
      return;
    }
    if (picked === null) return;
    const saved = await backup.save(picked);
    haptics.notify(saved ? 'success' : 'error');
    if (saved) leave();
  };
  const notNow = () => {
    haptics.selection();
    leave();
  };

  return (
    <SheetScreen testID="calendar-screen" onClose={notNow}>
      <View style={styles.root}>
        {plans.state.status === 'loading' || settings.state.status === 'loading' ? (
          <LoadingState bare rows={1} />
        ) : (
          <View accessible accessibilityLabel={`Example event: ${event.title}, ${event.weekday} ${event.day}. ${event.reminders}`} style={[styles.preview, { backgroundColor: colors.cardAlt }]}>
            <View style={[styles.date, { backgroundColor: colors.sheet }]}>
              <AppText variant="micro" style={[styles.weekday, { color: colors.dangerInk }]}>
                {event.weekday.toUpperCase()}
              </AppText>
              <AppText variant="greeting" style={[styles.day, { color: colors.text }]}>
                {event.day}
              </AppText>
            </View>
            <View style={styles.event}>
              <View style={[styles.bar, { borderLeftColor: colors.wallet.teal, backgroundColor: tint(colors.wallet.teal, 0.22) }]}>
                <AppText variant="subsDetailStrong" style={{ color: colors.text }}>
                  {event.title}
                </AppText>
              </View>
              <View style={styles.alert}>
                <BellIcon color={colors.textMuted} size={14} />
                <AppText variant="label" style={[styles.grow, { color: colors.textMuted }]}>
                  {event.reminders}
                </AppText>
              </View>
            </View>
          </View>
        )}
        <View style={styles.words}>
          <AppText variant="sheetTitle" accessibilityRole="header" style={{ color: colors.text }}>
            Back up reminders in your calendar?
          </AppText>
          <AppText variant="subsText" style={{ color: colors.textMuted }}>
            Your calendar app still reminds you if Android stops bapp. Event titles like this one sync to your calendar account.
          </AppText>
        </View>
        {calendars && calendars.length > 0 ? (
          <View accessibilityRole="radiogroup" accessibilityLabel="Calendar" style={[styles.group, { backgroundColor: colors.cardAlt }]}>
            {calendars.map((calendar, i) => {
              const on = calendar.id === picked;
              return (
                <PressScale
                  key={calendar.id}
                  accessibilityRole="radio"
                  accessibilityLabel={`${calendar.name}, ${calendar.syncs ? 'syncs' : 'on this phone only'}`}
                  aria-checked={on}
                  onPress={() => {
                    if (!on) haptics.selection();
                    setPicked(calendar.id);
                  }}
                  style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: colors.hairline }]}
                >
                  <View style={styles.grow}>
                    <AppText variant="subsText" style={{ color: colors.text }}>
                      {calendar.name}
                    </AppText>
                    <AppText variant="subsDetail" style={{ color: colors.textMuted }}>
                      {calendar.syncs ? 'Syncs to its account' : 'Not synced'}
                    </AppText>
                  </View>
                  <View style={[styles.radio, { borderColor: on ? colors.ink : colors.textMuted }]}>{on ? <View style={[styles.radioDot, { backgroundColor: colors.ink }]} /> : null}</View>
                </PressScale>
              );
            })}
          </View>
        ) : null}
        {calendars?.length === 0 ? (
          <AppText variant="subsText" style={{ color: colors.text }}>
            No calendar on this phone takes events. Add an account in your calendar app, then try again.
          </AppText>
        ) : null}
        {failed?.status === 'error' ? (
          <AppText variant="subsDetail" accessibilityRole="alert" style={{ color: colors.dangerInk }}>
            {failed.error.message}
          </AppText>
        ) : null}
        <PrimaryPill large label={calendars === null ? 'Choose a calendar' : 'Add to calendar'} onPress={() => void next()} disabled={busy || calendars?.length === 0} testID="calendar-add" />
        <View style={styles.skip}>
          <TextLink large label="Not now" onPress={notNow} testID="calendar-skip" />
        </View>
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  root: { gap: 16 },
  words: { gap: 6 },
  // Drawn 44 high here, and the large link is 48.
  skip: { marginVertical: -2 },
  weekday: { letterSpacing: 1 },
  day: { lineHeight: 28, letterSpacing: 0 },
  grow: { flex: 1, minWidth: 0 },
  preview: { flexDirection: 'row', gap: 14, padding: 14, borderRadius: radii.card },
  date: { width: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  event: { flex: 1, gap: 6, justifyContent: 'center' },
  bar: { borderRadius: 10, borderLeftWidth: 4, paddingVertical: 8, paddingHorizontal: 10 },
  alert: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  group: { borderRadius: radii.card, paddingHorizontal: 16, paddingVertical: 4 },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 12, height: 12, borderRadius: 6 },
});
