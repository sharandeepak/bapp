import { useState } from 'react';

import { addDays, daysBetween } from '@/lib/days';
import { monthYear, shortDay, weekdayDay } from '@/lib/labels';
import { amountInputOf, formatINR, parseAmountInput } from '@/lib/money';
import { dayKeyOf, nextPeriodKey, previousPeriodKey } from '@/lib/period';
import { UPI_APP_NAMES } from '@/services/payment-service';
import { badgeOf, POPULAR_SERVICES, QUICK_ADD_SERVICES } from '@/services/subscription-catalog';
import { addReminder, formStart, NAME_LIMIT, REMINDER_LIMIT, removeReminder } from '@/services/subscription-form';
import { offsetText, remindersText } from '@/services/subscription-text';
import { UPI_APP_SHORT } from '@/services/upi-app-choice';
import { UPI_APP_IDS, type UpiAppId } from '@/types/settings';
import type { BillingCycle, PayMethod, QuickAddService, ReminderOffset, Subscription, SubscriptionInput } from '@/types/subscriptions';

import { useSetting } from './use-setting';
import { useSubscriptionForm } from './use-subscriptions';
import { useWalletList } from './use-wallets';

export type { QuickAddService } from '@/types/subscriptions';

export const CYCLE_OPTIONS: { value: BillingCycle; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'half_yearly', label: 'Half-yearly' },
  { value: 'yearly', label: 'Yearly' },
];
export const PAY_OPTIONS: { value: PayMethod; label: string }[] = [
  { value: 'upi_autopay', label: 'UPI AutoPay' },
  { value: 'card', label: 'Card' },
  { value: 'app_store', label: 'App store' },
  { value: 'other', label: 'Other' },
];
export const UPI_APP_OPTIONS = UPI_APP_IDS.map((id) => ({ id, name: UPI_APP_NAMES[id], short: UPI_APP_SHORT[id] }));

/** The quick-add services whose name holds what you typed. With nothing typed, the common ones lead and `more` holds the rest. */
export function findServices(query: string): { first: readonly QuickAddService[]; more: readonly QuickAddService[] } {
  const text = query.trim().toLowerCase();
  if (text === '') return { first: QUICK_ADD_SERVICES.slice(0, POPULAR_SERVICES), more: QUICK_ADD_SERVICES.slice(POPULAR_SERVICES) };
  return { first: QUICK_ADD_SERVICES.filter((s) => s.name.toLowerCase().includes(text)), more: [] };
}

const today = () => dayKeyOf(new Date().toISOString());

/** What the form starts from: a picked service, a typed name, or a saved subscription. */
export type EditorStart = { service: QuickAddService } | { name: string } | { saved: Subscription };

/**
 * The add and edit form. `submit` resolves with the saved id and whether to ask about the calendar,
 * `null` after a refusal or failure (its message is in `error`), or 'busy' for a second tap.
 */
export function useSubscriptionEditor(start: EditorStart) {
  const form = useSubscriptionForm();
  const wallets = useWalletList();
  const preferred = useSetting('preferredUpiApp');
  const defaults = useSetting('subscriptionReminders');
  const saved = 'saved' in start ? start.saved : null;
  const service = 'service' in start ? start.service : null;

  const [name, setName] = useState(saved?.name ?? service?.name ?? ('name' in start ? start.name : ''));
  const [priceText, setPriceText] = useState(amountInputOf(saved?.price ?? service?.price ?? 0).replace(/^0$/, ''));
  const [cycle, setCycle] = useState<BillingCycle>(saved?.cycle ?? service?.cycle ?? 'monthly');
  const [opened] = useState(() => (saved ? formStart(saved, today()) : null));
  const [trial, setTrial] = useState(opened?.trial ?? false);
  const [day, setDay] = useState<string | null>(opened?.nextChargeOn ?? null);
  const [payMethod, setPayMethod] = useState<PayMethod>(saved?.payMethod ?? 'upi_autopay');
  const [pickedApp, setPickedApp] = useState<UpiAppId | null>(saved?.upiApp ?? null);
  const [pickedWallet, setPickedWallet] = useState<string | null>(saved?.walletId ?? null);
  const [pickedReminders, setPickedReminders] = useState<ReminderOffset[] | null>(saved?.reminders ?? null);

  const upiApp = pickedApp ?? (saved ? null : preferred.state.status === 'ready' ? preferred.state.data : null);
  const list = wallets.state.status === 'ready' ? wallets.state.data : [];
  const wallet = list.find((w) => w.id === pickedWallet) ?? list.find((w) => w.isSystem) ?? null;
  const reminders = pickedReminders ?? (defaults.state.status === 'ready' ? defaults.state.data : []);
  const state = saved ? form.editState : form.addState;
  /** Any change clears the message of the last try. */
  const change = <T,>(set: (value: T) => void) => (value: T) => {
    form.reset();
    set(value);
  };

  const submit = async () => {
    if (form.isRunning()) return 'busy' as const;
    const input: SubscriptionInput = {
      name, cycle, trial, payMethod, upiApp,
      serviceKey: saved?.serviceKey ?? service?.key ?? null,
      price: parseAmountInput(priceText) ?? 0,
      nextChargeOn: day ?? '',
      // As picked, not as listed: a save before the wallets load must not move the plan to "Other".
      walletId: pickedWallet,
      reminders: pickedReminders,
    };
    if (saved) return (await form.edit(saved.id, input)) ? { id: saved.id, askCalendar: false } : null;
    return (await form.add(input)) ?? null;
  };

  return {
    isNew: saved === null,
    /** Typed names can change; a listed service keeps its own. */
    canRename: service === null,
    name, setName: change(setName), nameLimit: NAME_LIMIT,
    badge: badgeOf({ name: name || '+', serviceKey: saved?.serviceKey ?? service?.key ?? null }),
    priceText, setPriceText: change(setPriceText),
    cycle, setCycle: change(setCycle),
    trial, setTrial: change(setTrial),
    day, setDay: change(setDay),
    dayLabel: day ? shortDay(day) : 'Pick a day',
    payMethod, setPayMethod: change(setPayMethod),
    upiApp, setUpiApp: change(setPickedApp),
    upiAppLabel: upiApp ? UPI_APP_NAMES[upiApp] : 'Pick an app',
    wallets: { status: wallets.state.status, retry: wallets.retry, items: list.map((w) => ({ id: w.id, emoji: w.icon, name: w.name, accent: w.colorKey })) },
    walletId: wallet?.id ?? null,
    walletLabel: wallet ? `${wallet.icon} ${wallet.name}` : 'Other',
    setWallet: change(setPickedWallet),
    reminders, setReminders: change(setPickedReminders),
    remindersLabel: remindersText(reminders),
    saving: state.status === 'running',
    isSaving: form.isRunning,
    error: state.status === 'error' ? state.error.message : null,
    submit,
  };
}

/** The day picker: a month to page through, from today on, and shortcuts for a trial's length. */
export function useDayPicker(value: string | null) {
  const first = today();
  const [month, setMonth] = useState((value && value > first ? value : first).slice(0, 7));
  return {
    month,
    title: monthYear(month),
    first,
    back: month > first.slice(0, 7) ? () => setMonth(previousPeriodKey(month)) : null,
    // A yearly plan's next charge is at most a year away.
    next: daysBetween(first, `${month}-01`) < 366 ? () => setMonth(nextPeriodKey(month)) : null,
    trials: [7, 14, 30].map((days) => ({ day: addDays(first, days), label: `${days} days` })),
    labelOf: weekdayDay,
  };
}

const DAYS = [0, 1, 2, 3, 5, 7, 14, 30].map((value) => ({ value, label: value === 0 ? 'Same day' : value === 1 ? '1 day' : `${value} days` }));
const TIMES = Array.from({ length: 17 }, (_, i) => `${String(i + 6).padStart(2, '0')}:00`).map((value) => ({ value, label: offsetText({ daysBefore: 0, time: value }).split(', ')[1].replace(':00', '') }));

/** The reminder list: remove one, or pick a day and a time to add one. */
export function useReminderPicker(reminders: ReminderOffset[], onChange: (reminders: ReminderOffset[]) => void) {
  const [daysBefore, setDaysBefore] = useState(1);
  const [time, setTime] = useState('09:00');
  return {
    rows: reminders.map((r) => ({ key: `${r.daysBefore} ${r.time}`, label: offsetText(r), remove: () => onChange(removeReminder(reminders, r)) })),
    days: DAYS, times: TIMES, daysBefore, time, setDaysBefore, setTime,
    addLabel: `Add ${offsetText({ daysBefore, time })}`,
    exists: reminders.some((r) => r.daysBefore === daysBefore && r.time === time),
    full: reminders.length >= REMINDER_LIMIT,
    limitText: `${REMINDER_LIMIT} reminders is the most a plan can have.`,
    add: () => onChange(addReminder(reminders, { daysBefore, time })),
  };
}

/** The event shown on "Add to calendar?". */
export function calendarPreview(item: { name: string; price: number; chargeOn: string; state: string } | undefined, reminders: string) {
  const shown = item ?? { name: 'Spotify', price: 11900, chargeOn: addDays(today(), 7), state: 'trial' };
  return {
    weekday: weekdayDay(shown.chargeOn).split(' ')[0],
    day: shortDay(shown.chargeOn).split(' ')[0],
    title: `${shown.name}${shown.state === 'trial' ? ' trial ends' : ''}, ${formatINR(shown.price)}`,
    reminders: reminders === 'None' ? 'No reminders' : `Reminds you ${reminders.toLowerCase()}`,
  };
}
