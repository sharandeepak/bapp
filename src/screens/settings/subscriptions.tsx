// Settings > Subscriptions (design `settings-subs`, SPEC.md section 15): the reminders a new plan
// starts with, the amount that rings as an alarm, the calendar backup and reminder health. The section
// sits in the list, and its sheets at the end of the screen, so their scrim covers all of it.
import { router } from 'expo-router';
import { useState } from 'react';

import { AmountInput } from '@/components/amount-input';
import { AppText } from '@/components/app-text';
import { PrimaryPill } from '@/components/button';
import { CalendarIcon, ClockIcon, ShieldIcon } from '@/components/icons';
import { Sheet, useOpenings } from '@/components/sheet';
import { LoadingState } from '@/components/states';
import { Toggle } from '@/components/toggle';
import { settingsWords } from '@/hooks/subscription-view';
import { useHaptics } from '@/hooks/use-haptics';
import { useCalendarBackup, useReminderDefaults, useSubscriptionSettings } from '@/hooks/use-subscriptions';
import { useTheme } from '@/theme';

import { RemindersSheet } from '../subscription-form/reminders-sheet';
import { useNameLines } from '../subscriptions/countdown';
import { BellIcon } from './icons';
import { Row, Section } from './rows';

export type SubscriptionSheet = 'reminders' | 'alarm';
type SettingsState = ReturnType<typeof useSubscriptionSettings>;

export function SubscriptionsSection({ state, retry, onOpen }: Pick<SettingsState, 'state' | 'retry'> & { onOpen: (sheet: SubscriptionSheet) => void }) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const calendar = useCalendarBackup();
  const narrow = useNameLines() > 1;

  if (state.status === 'loading') {
    return (
      <Section title="Subscriptions">
        <LoadingState bare rows={2} />
      </Section>
    );
  }
  if (state.status === 'error') {
    return (
      <Section title="Subscriptions">
        <Row icon={BellIcon} label="Couldn't load reminder settings" status={{ text: 'Tap to try again', color: colors.dangerInk }} onPress={retry} divider={false} />
      </Section>
    );
  }

  const words = settingsWords(state.data);
  const open = (sheet: SubscriptionSheet) => () => {
    haptics.impact('light');
    onOpen(sheet);
  };
  const setCalendar = (on: boolean) => {
    haptics.selection();
    if (on) router.navigate('/subscription/calendar');
    else void calendar.save(null);
  };

  return (
    <Section title="Subscriptions" testID="settings-subscriptions">
      <Row icon={BellIcon} label="Default reminders" status={{ text: words.reminders, color: colors.textMuted }} onPress={open('reminders')} testID="default-reminders-row" />
      <Row icon={ClockIcon} label="Ring as alarm" status={{ text: words.alarm, color: colors.textMuted }} onPress={open('alarm')} testID="alarm-threshold-row" />
      <Row
        icon={CalendarIcon}
        label="Add to calendar"
        status={calendar.saveState.status === 'error' ? { text: "Couldn't change the calendar. Try again.", color: colors.dangerInk } : { text: words.calendar, color: colors.textMuted }}
        control={<Toggle value={state.data.calendar.name !== null} onValueChange={setCalendar} disabled={!state.data.calendar.available || calendar.saveState.status === 'running'} accessibilityLabel="Add to calendar" testID="calendar-toggle" />}
      />
      <Row
        icon={ShieldIcon}
        label="Reminder health"
        // "Notifications off" leaves no room for the label on a narrow window or with large text.
        {...(narrow ? { status: { text: words.health, color: words.healthy ? colors.textMuted : colors.warningInk } } : { value: words.health, valueColor: words.healthy ? undefined : colors.warningInk })}
        onPress={() => router.navigate('/settings/reminders')}
        divider={false}
        testID="reminder-health-row"
      />
    </Section>
  );
}

/** The two sheets of the section. Render them last on the screen. */
export function SubscriptionSheets({ state, sheet, onClose }: Pick<SettingsState, 'state'> & { sheet: SubscriptionSheet | null; onClose: () => void }) {
  const defaults = useReminderDefaults();
  const openings = useOpenings(sheet === 'alarm');
  if (state.status !== 'ready') return null;
  return (
    <>
      <RemindersSheet
        isPresented={sheet === 'reminders'}
        onDismiss={() => {
          defaults.resetReminders();
          onClose();
        }}
        title="Default reminders"
        value={state.data.reminders}
        busy={defaults.remindersState.status === 'running'}
        onChange={(value) => void defaults.saveReminders(value)}
        error={defaults.remindersState.status === 'error' ? defaults.remindersState.error.message : null}
      />
      <Sheet isPresented={sheet === 'alarm'} onDismiss={onClose} title="Ring as alarm" subtitle="The last reminder rings when a charge is this much or more. A free trial always rings." testID="alarm-sheet">
        <ThresholdForm key={openings} start={settingsWords(state.data).threshold} onDone={onClose} />
      </Sheet>
    </>
  );
}

/** Holds its own save, so a refused amount is forgotten when the sheet opens again. */
function ThresholdForm({ start, onDone }: { start: string; onDone: () => void }) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const defaults = useReminderDefaults();
  const [text, setText] = useState(start);
  const { status } = defaults.thresholdState;
  const save = async () => {
    if (defaults.isSavingThreshold()) return;
    haptics.impact('light');
    if (await defaults.saveThreshold(text)) onDone();
    else haptics.notify('error');
  };
  return (
    <>
      <AmountInput centred text={text} onChangeText={setText} accessibilityLabel="Amount that rings, in rupees" testID="alarm-threshold" />
      {defaults.thresholdState.status === 'error' ? (
        <AppText variant="body" accessibilityRole="alert" style={{ color: colors.dangerInk }}>
          {defaults.thresholdState.error.message}
        </AppText>
      ) : null}
      <PrimaryPill large label="Save" onPress={() => void save()} disabled={status === 'running'} testID="alarm-threshold-save" />
    </>
  );
}
