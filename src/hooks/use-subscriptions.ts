import { router } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { AppState } from 'react-native';

import { parseAmountInput } from '@/lib/money';
import type { AppEvent } from '@/services/events';
import type { ReminderWarning, SubscriptionDetail, SubscriptionSettings, SubscriptionsOverview } from '@/services/subscription-service';
import type { CancelChecks, DeviceCalendar, ReminderAnswer, ReminderHealthFix, ReminderOffset, SubscriptionInput } from '@/types/subscriptions';
import type { UpiAppId } from '@/types/settings';

import { type ActionState, useAction } from './use-action';
import { toError, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { ReminderWarning, SubscriptionDetail, SubscriptionSettings, SubscriptionsOverview } from '@/services/subscription-service';

const onSubscriptionsChange = (event: AppEvent) => event.type === 'subscriptions-changed' || event.type === 'entries-changed';

/** The Subscriptions tab: plans, Up next, monthly cost, and the rows the Month and Spend views lay out. */
export function useSubscriptions() {
  return useServiceQuery<SubscriptionsOverview>('subscriptions', (s) => s.subscriptions.overview(), { events: onSubscriptionsChange, foreground: true });
}

/** One subscription's screen. A deleted one is the `error` state. */
export function useSubscription(id: string) {
  return useServiceQuery<SubscriptionDetail>(`subscription-${id}`, (s) => s.subscriptions.get(id), {
    events: (event) => onSubscriptionsChange(event) || event.type === 'wallets-changed',
    settingKeys: ['alarmThreshold', 'calendarBackup'],
    foreground: true,
  });
}

/**
 * The answers and switches of one subscription, on the tab and on its screen. Each resolves true, or
 * undefined after a failure (kept in `state`) or while another runs (`isRunning`).
 */
export function useSubscriptionActions() {
  const { subscriptions } = useServices();
  const action = useAction(async (step: () => Promise<void>) => {
    await step();
    return true as const;
  });
  return {
    keep: (id: string) => action.run(() => subscriptions.keep(id)),
    cancel: (id: string, checks?: CancelChecks) => action.run(() => subscriptions.cancel(id, checks)),
    setChecks: (id: string, checks: CancelChecks) => action.run(() => subscriptions.setChecks(id, checks)),
    restart: (id: string) => action.run(() => subscriptions.restart(id)),
    remove: (id: string) => action.run(() => subscriptions.remove(id)),
    setReminders: (id: string, on: boolean) => action.run(() => subscriptions.setReminders(id, on)),
    state: action.state,
    isRunning: action.isRunning,
  };
}

/** Opens the UPI app that holds a mandate. Resolves false when it could not be opened. */
export function useOpenUpiApp() {
  const { payments } = useServices();
  return (app: UpiAppId) => payments.openApp(app).catch(() => false);
}

/**
 * The add and edit form. `add` saves, then asks Android for what the reminders need, and resolves
 * with whether to ask about the calendar. Both resolve undefined after a failure (kept in `state`).
 */
export function useSubscriptionForm() {
  const { subscriptions } = useServices();
  const add = useAction(async (input: SubscriptionInput) => {
    const id = await subscriptions.add(input);
    // Saved: a permission that cannot be asked shows as the warning on the tab, not as a failed save.
    const { askCalendar } = await subscriptions.askPermissions(id).catch(() => ({ askCalendar: false }));
    return { id, askCalendar };
  });
  const edit = useAction(async (id: string, input: SubscriptionInput) => {
    await subscriptions.edit(id, input);
    return true as const;
  });
  return { add: add.run, addState: add.state, edit: edit.run, editState: edit.state, isRunning: () => add.isRunning() || edit.isRunning(), reset: () => (add.reset(), edit.reset()) };
}

/** "Add to calendar?": `load` asks for access and lists the calendars; `save` turns the backup on, or off with null. */
export function useCalendarBackup() {
  const { subscriptions } = useServices();
  const load = useAction((): Promise<DeviceCalendar[]> => subscriptions.calendars());
  const save = useAction(async (calendarId: string | null) => {
    await subscriptions.setCalendar(calendarId);
    return true as const;
  });
  return { load: load.run, loadState: load.state, save: save.run, saveState: save.state };
}

/** Settings > Subscriptions, and its Reminder health screen with the Fix buttons. */
export function useSubscriptionSettings() {
  const { subscriptions } = useServices();
  const query = useServiceQuery<SubscriptionSettings>('subscription-settings', (s) => s.subscriptions.settings(), {
    events: (e) => e.type === 'subscriptions-changed',
    settingKeys: ['subscriptionReminders', 'alarmThreshold', 'calendarBackup', 'calendarId'],
    foreground: true,
  });
  const fix = useAction((kind: ReminderHealthFix) => subscriptions.fixHealth(kind));
  return { state: query.state, retry: query.retry, fix: fix.run, fixState: fix.state };
}

/** Why reminders may not come, for the warning on Home. Null while loading, or when all is well. */
export function useReminderWarning(): { warning: ReminderWarning | null; fix: () => Promise<unknown>; fixState: ActionState } {
  const { subscriptions } = useServices();
  const query = useServiceQuery<ReminderWarning | null>('reminder-warning', (s) => s.subscriptions.warning(), { events: (e) => e.type === 'subscriptions-changed', foreground: true });
  const warning = query.state.status === 'ready' ? query.state.data : null;
  const fix = useAction((kind: ReminderWarning) => subscriptions.fixHealth(kind));
  return { warning, fix: async () => (warning ? fix.run(warning) : undefined), fixState: fix.state };
}

/** Settings: the default reminders and the amount that rings. Each resolves true, or undefined after a failure. */
export function useReminderDefaults() {
  const { subscriptions } = useServices();
  const reminders = useAction(async (value: ReminderOffset[]) => {
    await subscriptions.setDefaultReminders(value);
    return true as const;
  });
  /** `text` as typed: "500". The service refuses a blank one. */
  const threshold = useAction(async (text: string) => {
    await subscriptions.setAlarmThreshold(parseAmountInput(text) ?? NaN);
    return true as const;
  });
  return { saveReminders: reminders.run, remindersState: reminders.state, resetReminders: reminders.reset, saveThreshold: threshold.run, thresholdState: threshold.state, isSavingThreshold: threshold.isRunning };
}

/** Saves each answer again, in order. Returns those that failed again. */
async function saveAgain(unsaved: ReminderAnswer[], save: (answer: ReminderAnswer) => Promise<void>): Promise<ReminderAnswer[]> {
  const failed: ReminderAnswer[] = [];
  for (const answer of unsaved) await save(answer).catch(() => failed.push(answer));
  return failed;
}

/**
 * App-wide, mount once in the root layout. Runs subscription catch-up on start, on each return and
 * after new entries, and saves the buttons tapped on reminders. A tap that needs a screen opens the
 * subscription. `failed` says which banner to show; `retry` runs it again. An answer that was not
 * saved keeps its banner up until it is: a catch-up that works does not clear it.
 */
export function useSubscriptionSync(): { failed: 'answer' | 'reminders' | null; retry: () => void } {
  const { subscriptions, events } = useServices();
  const [error, setError] = useState<Error | null>(null);
  const [unsaved, setUnsaved] = useState<ReminderAnswer[]>([]);

  const run = useEffectEvent((rearm: boolean) => {
    subscriptions.catchUp({ rearm }).then(
      () => setError(null),
      (failure: unknown) => setError(toError(failure)),
    );
  });

  useEffect(() => {
    // Android drops reminders at a force stop, so a start sets them all again (ADR 0003).
    run(true);
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') run(false);
    });
    const offEvents = events.subscribe((event) => {
      if (event.type === 'entries-changed') run(false);
      if (event.type === 'reminders-failed') setError(event.error);
    });
    const offAnswers = subscriptions.listenForAnswers(
      (id) => router.push({ pathname: '/subscription/[id]', params: { id } }),
      (_failure, answer) => setUnsaved((now) => [...now, answer]),
    );
    return () => {
      appState.remove();
      offEvents();
      offAnswers();
    };
  }, [subscriptions, events]);

  const retry = () => {
    const tried = unsaved;
    void saveAgain(tried, (answer) => subscriptions.answer(answer))
      .then((failed) => {
        // One tapped while these ran stays in the list.
        setUnsaved((now) => now.filter((answer) => failed.includes(answer) || !tried.includes(answer)));
        return subscriptions.catchUp({ rearm: true });
      })
      .then(
        () => setError(null),
        (failure: unknown) => setError(toError(failure)),
      );
  };
  return { failed: unsaved.length > 0 ? 'answer' : error ? 'reminders' : null, retry };
}
