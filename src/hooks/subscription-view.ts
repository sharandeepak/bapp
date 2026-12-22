// What the Subscriptions screens show, built from the service's rows with the words of
// `subscription-text.ts`. Pure mappers, plus the picked month of the Month and Spend views.
import { useState } from 'react';

import { addDays } from '@/lib/days';
import { monthName, monthYear, shortDay, timeMeta, weekdayDay, weekdayName } from '@/lib/labels';
import { amountInputOf, formatINR } from '@/lib/money';
import { nextPeriodKey, previousPeriodKey } from '@/lib/period';
import { UPI_APP_NAMES } from '@/services/payment-service';
import type { SubscriptionDetail, SubscriptionSettings, SubscriptionsOverview } from '@/services/subscription-service';
import { paysWith, remindersLine, subscriptionWords } from '@/services/subscription-text';
import { dialDays, monthCharges, runway, subscriptionSpendSeries, type DialDay, type SpendMonth, type SubscriptionItem } from '@/services/subscription-view';
import type { WalletColorKey } from '@/types/ledger';
import type { ReminderHealth, ReminderHealthFix } from '@/types/subscriptions';

export { offsetText, remindersText } from '@/services/subscription-text';
export type { DialDay } from '@/services/subscription-view';

/** One plan, in words. */
export type SubscriptionCard = {
  id: string;
  name: string;
  initials: string;
  accent: WalletColorKey;
  trial: boolean;
  kept: boolean;
  /** Its last charge was more than the one before it. */
  priceUp: boolean;
  /** Pays by UPI AutoPay, so cancelling has two steps. */
  twoSteps: boolean;
  amount: string;
} & ReturnType<typeof subscriptionWords>;

export const cardOf = (item: SubscriptionItem): SubscriptionCard => ({
  id: item.id,
  name: item.name,
  initials: item.initials,
  accent: item.accent,
  trial: item.state === 'trial',
  kept: item.kept,
  priceUp: item.priceUp,
  twoSteps: item.payMethod === 'upi_autopay',
  amount: formatINR(item.price),
  ...subscriptionWords(item),
});

export type StopView = SubscriptionCard & { day: string; weekday: string };
export type RunwayView =
  | { key: string; kind: 'month'; label: string }
  | { key: string; kind: 'gap'; height: number; label: string }
  | { key: string; kind: 'stop'; /** Its place among the stops, for the stagger. */ index: number; stop: StopView };

export type StoppedView = { id: string; name: string; initials: string; meta: string; warn: boolean };

export type SubscriptionsView = {
  empty: boolean;
  headline: string;
  upNext: SubscriptionCard | null;
  /** "Missed the 9:00 am reminder. Your phone may have been off.", or "Notifications are off." */
  missed: string | null;
  warning: string | null;
  runway: RunwayView[];
  stopped: StoppedView[];
};

/** Paise. The header rounds the monthly cost to whole rupees. */
const RUPEE = 100;

const WARNINGS = { notifications: "Notifications are off, so reminders can't show.", alarms: "Alarms are off, so evening reminders can't ring." };
const appOf = (item: Pick<SubscriptionItem, 'upiApp'>) => (item.upiApp ? UPI_APP_NAMES[item.upiApp] : 'your UPI app');
const missedText = (at: string, warning: SubscriptionsOverview['warning']) => `Missed the ${timeMeta(at).split(',')[0]} reminder. ${warning === 'notifications' ? 'Notifications are off.' : 'Your phone may have been off.'}`;
const cancelledOn = (item: SubscriptionItem) => (item.cancelledAt ? timeMeta(item.cancelledAt).split(', ')[1] : '');

export function subscriptionsView(data: SubscriptionsOverview): SubscriptionsView {
  const { live, stopped, upNext, missedAt, monthlyCost, warning } = data;
  let index = 0;
  return {
    empty: live.length + stopped.length === 0,
    headline: live.length === 0 ? (stopped.length > 0 ? 'Nothing coming up' : 'Nothing tracked yet') : `${formatINR(Math.round(monthlyCost / RUPEE) * RUPEE)} a month across ${live.length} ${live.length === 1 ? 'plan' : 'plans'}`,
    upNext: upNext ? cardOf(upNext) : null,
    missed: missedAt ? missedText(missedAt, warning) : null,
    warning: warning ? WARNINGS[warning] : null,
    runway: runway(live, upNext?.id ?? null).map((row, i): RunwayView => {
      if (row.kind === 'month') return { key: row.month, kind: 'month', label: monthName(row.month) };
      if (row.kind === 'gap') return { key: `gap${i}`, kind: 'gap', height: row.height, label: row.later === null ? '' : `${row.later} days later` };
      const { chargeOn, id } = row.item;
      return { key: id, kind: 'stop', index: index++, stop: { ...cardOf(row.item), day: String(Number(chargeOn.slice(8))), weekday: weekdayName(chargeOn) } };
    }),
    stopped: stopped.map((item) => ({
      id: item.id,
      name: item.name,
      initials: item.initials,
      warn: item.autopayOpen,
      meta: item.autopayOpen ? `AutoPay still open in ${appOf(item)}` : `Cancelled ${cancelledOn(item)}`,
    })),
  };
}

const MONTHS_EACH_WAY = 12;

/** The month dial: a month to page through, and the day picked on it. */
export function useMonthDial({ subscriptions, charges, today }: Pick<SubscriptionsOverview, 'subscriptions' | 'charges' | 'today'>) {
  const thisMonth = today.slice(0, 7);
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  let month = thisMonth;
  for (let i = 0; i < Math.abs(offset); i++) month = offset > 0 ? nextPeriodKey(month) : previousPeriodKey(month);

  const spend = monthCharges(subscriptions, charges, month);
  const days = dialDays(spend.charges);
  const day = days.find((d) => d.on === picked) ?? null;
  const due = spend.total - spend.paid;
  const count = spend.charges.length;
  const line = count === 0 ? 'No charges' : spend.paid === 0 ? `${count} ${count === 1 ? 'charge' : 'charges'} due` : due === 0 ? 'All paid' : `${formatINR(spend.paid)} paid, ${formatINR(due)} due`;
  const page = (step: number) => {
    // From the last value, so two quick taps move two months.
    setOffset((now) => Math.max(-MONTHS_EACH_WAY, Math.min(MONTHS_EACH_WAY, now + step)));
    setPicked(null);
  };

  return {
    title: monthYear(month),
    length: Number(addDays(`${nextPeriodKey(month)}-01`, -1).slice(8)),
    /** Today's day of the month, or null in another month. */
    today: month === thisMonth ? Number(today.slice(8)) : null,
    /** Days up to here are over. */
    passed: month < thisMonth ? 31 : month > thisMonth ? 0 : Number(today.slice(8)) - 1,
    days,
    picked: day,
    centre: day ? { over: weekdayDay(day.on), big: formatINR(day.total), line: dayLine(day) } : { over: monthName(month), big: formatINR(spend.total), line },
    /** Rows for a day with more than one charge. */
    rows: day && day.charges.length > 1 ? day.charges.map((c) => ({ id: c.subscriptionId, name: c.name, accent: c.accent, state: STATE_WORDS[c.state], amount: formatINR(c.amount) })) : [],
    pick: (on: string) => setPicked(on === picked ? null : on),
    labelOf: (d: DialDay) => `${shortDay(d.on)}, ${dayLine(d)}, ${formatINR(d.total)}`,
    back: offset > -MONTHS_EACH_WAY ? () => page(-1) : null,
    next: offset < MONTHS_EACH_WAY ? () => page(1) : null,
  };
}
export type MonthDialView = ReturnType<typeof useMonthDial>;

const STATE_WORDS = { paid: 'Paid', due: 'Due', trial: 'Trial ends' };
const dayLine = ({ charges, state }: DialDay) => (charges.length > 1 ? `${charges.length} charges` : `${charges[0].name}, ${STATE_WORDS[state].toLowerCase()}`);

/** The Spend view: 12 months and the next 3, with one month picked. */
export function useSpendMonths({ subscriptions, charges, today }: Pick<SubscriptionsOverview, 'subscriptions' | 'charges' | 'today'>) {
  const [picked, setPicked] = useState(today.slice(0, 7));
  const months = subscriptionSpendSeries(subscriptions, charges, today);
  const top = Math.max(1, ...months.map((m) => m.total));
  const current = months.find((m) => m.month === picked) ?? months[0];
  const status = statusOf(current);
  return {
    title: `${monthYear(current.month)}${status ? `, ${status}` : ''}`,
    total: formatINR(current.total),
    columns: months.map((m) => ({
      month: m.month,
      letter: monthName(m.month)[0],
      picked: m === current,
      label: `${monthYear(m.month)}, ${formatINR(m.total)}${statusOf(m) ? ` ${statusOf(m)}` : ''}`,
      parts: [...m.parts].reverse().map((p) => ({ key: `${p.subscriptionId}${p.paid}`, accent: p.accent, paid: p.paid, share: p.amount / top })),
    })),
    rows: current.parts.map((p) => ({ key: `${p.subscriptionId}${p.paid}`, id: p.subscriptionId, name: p.name, accent: p.accent, paid: p.paid, state: status === 'paid and due' ? (p.paid ? 'Paid' : 'Due') : '', amount: formatINR(p.amount) })),
    pick: setPicked,
  };
}
export type SpendMonthsView = ReturnType<typeof useSpendMonths>;

const statusOf = ({ total, paid }: SpendMonth) => (total === 0 ? '' : paid === total ? 'paid' : paid === 0 ? 'expected' : 'paid and due');

export type TrackStopView = { key: string; top: string; sub: string; past: boolean; kind: 'reminder' | 'alarm' | 'charge' };

/** One subscription's screen. */
export type SubscriptionDetailView = {
  card: SubscriptionCard;
  cancelled: boolean;
  /** "On 12 Nov. No more reminders." */
  stoppedLine: string;
  remindersOn: boolean;
  track: { stops: TrackStopView[]; progress: number } | null;
  /** The AutoPay of a cancelled plan was not ticked as revoked. */
  autopayOpen: boolean;
  /** The plan with the merchant was not ticked as cancelled. */
  planOpen: boolean;
  /** "GPay", or "your UPI app". */
  upiAppName: string;
  paysWith: string;
  wallet: string;
  calendar: string;
  total: string;
  charges: { id: string; date: string; amount: string; tag: 'verified' | 'notVerified' | 'cancelled' | null; up: string | null }[];
};

export function detailView({ subscription, item, wallet, track, charges, total, calendarName }: SubscriptionDetail): SubscriptionDetailView {
  const cancelled = item.state === 'cancelled';
  const trial = item.state === 'trial';
  const thisYear = item.chargeOn.slice(0, 4);
  return {
    card: cardOf(item),
    cancelled,
    stoppedLine: `On ${cancelledOn(item)}. No more reminders.`,
    remindersOn: subscription.remindersOn && subscription.reminders.length > 0,
    track: track && {
      progress: track.progress,
      stops: track.stops.map((stop) => {
        const [time, day] = timeMeta(stop.at).split(', ');
        if (stop.kind === 'charge') return { key: 'charge', top: shortDay(item.chargeOn), sub: trial ? 'Trial ends' : 'Charge', past: false, kind: 'charge' };
        return { key: stop.at, top: day, sub: stop.alarm ? `${time}, alarm` : time, past: stop.past, kind: stop.alarm ? 'alarm' : 'reminder' };
      }),
    },
    autopayOpen: item.autopayOpen,
    planOpen: cancelled && subscription.cancelChecks?.merchant === false,
    upiAppName: appOf(item),
    paysWith: paysWith(subscription),
    wallet: wallet ? `${wallet.icon} ${wallet.name}` : 'Other',
    calendar: calendarName ?? 'Off',
    total: total > 0 ? `${formatINR(total)} so far` : '',
    charges: charges.map((c) => ({
      id: c.entryId,
      date: c.on.slice(0, 4) === thisYear ? shortDay(c.on) : `${shortDay(c.on)} ${c.on.slice(0, 4)}`,
      amount: formatINR(c.amount),
      tag: c.refunded ? 'cancelled' : c.verification === 'auto' ? 'notVerified' : c.verification === 'sms' || c.verification === 'email' ? 'verified' : null,
      up: c.up > 0 ? `+${formatINR(c.up)}` : null,
    })),
  };
}

const ANDROID_ONLY = 'Android app only';

/** The lines of Settings > Subscriptions. */
export function settingsWords({ reminders, alarmThreshold, calendar, health }: SubscriptionSettings) {
  const off = health.notifications === 'off' ? 'Notifications off' : health.alarms === 'off' ? 'Alarms off' : null;
  return {
    reminders: remindersLine(reminders),
    alarm: `Trials, and charges of ${formatINR(alarmThreshold)} or more`,
    threshold: amountInputOf(alarmThreshold),
    calendar: calendar.available ? (calendar.name ?? 'Off') : ANDROID_ONLY,
    health: health.notifications === 'unavailable' ? ANDROID_ONLY : (off ?? 'All on'),
    healthy: off === null,
  };
}

type HealthRow = { kind: ReminderHealthFix; label: string; text: string; tone: 'ok' | 'off' | 'none'; action: string | null };

export function healthRows(health: ReminderHealth): HealthRow[] {
  const row = (kind: 'notifications' | 'alarms', label: string, why: string): HealthRow => {
    const state = health[kind];
    return { kind, label, text: state === 'ok' ? 'On' : state === 'off' ? why : ANDROID_ONLY, tone: state === 'ok' ? 'ok' : state === 'off' ? 'off' : 'none', action: state === 'off' ? 'Fix' : null };
  };
  const android = health.notifications !== 'unavailable';
  return [
    row('notifications', 'Notifications', 'Off. No reminder can show.'),
    row('alarms', 'Alarms & reminders', 'Off. The last reminder cannot ring, and others can come late.'),
    // Android does not tell bapp this setting, so the row says what to pick.
    { kind: 'battery', label: 'Battery', text: android ? 'Set bapp to Unrestricted, and allow autostart if your phone has it.' : ANDROID_ONLY, tone: 'none', action: android ? 'Open' : null },
  ];
}
