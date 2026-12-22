// What the Subscriptions tab and detail show (SPEC.md section 15, design/README.md "Subscriptions").
// Pure: the service loads the rows, these functions lay them out.
import { addDays, atTime, daysBetween } from '@/lib/days';
import { dayKeyOf, nextPeriodKey, previousPeriodKey } from '@/lib/period';
import type { Entry, Paise, PeriodKey, WalletColorKey } from '@/types/ledger';
import type { BillingCycle, LocalDate, Subscription } from '@/types/subscriptions';

import { badgeOf } from './subscription-catalog';
import { nextChargeDate, upcomingCharges } from './subscription-dates';

const MONTHS_PER_CYCLE: Record<BillingCycle, number> = { weekly: 12 / 52, monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 };

/** What the live plans cost a month, with longer plans spread over their months. */
export function monthlyCost(subscriptions: Subscription[]): Paise {
  return subscriptions.filter((s) => s.state !== 'cancelled').reduce((sum, s) => sum + Math.round(s.price / MONTHS_PER_CYCLE[s.cycle]), 0);
}

export type SubscriptionItem = Pick<Subscription, 'id' | 'name' | 'state' | 'price' | 'cycle' | 'payMethod' | 'upiApp' | 'cancelledAt'> & {
  initials: string;
  accent: WalletColorKey;
  /** Its next charge, or the end of its trial. For a cancelled one, the charge that will not come. */
  chargeOn: LocalDate;
  daysLeft: number;
  /** "Keep it" was answered for this charge. */
  kept: boolean;
  /** Cancelled, but the UPI AutoPay was not ticked as revoked. */
  autopayOpen: boolean;
  /** Its last charge was more than the one before it. Never for a trial or a cancelled plan. */
  priceUp: boolean;
};

function wentUp(id: string, charges: Entry[]): boolean {
  const mine = charges.filter((e) => e.subscription?.id === id && e.status !== 'cancelled').sort((a, b) => (a.subscription!.chargeOn > b.subscription!.chargeOn ? -1 : 1));
  return mine.length > 1 && mine[0].amount > mine[1].amount;
}

export function subscriptionItem(s: Subscription, today: LocalDate, charges: Entry[]): SubscriptionItem {
  const chargeOn = upcomingCharges(s, today, 1)[0]?.on ?? s.nextChargeOn;
  const { id, name, state, price, cycle, payMethod, upiApp, cancelledAt } = s;
  return {
    id, name, state, price, cycle, payMethod, upiApp, cancelledAt,
    ...badgeOf(s),
    chargeOn,
    daysLeft: daysBetween(today, chargeOn),
    kept: state !== 'cancelled' && s.keptChargeOn !== null && s.keptChargeOn >= chargeOn,
    autopayOpen: state === 'cancelled' && payMethod === 'upi_autopay' && !s.cancelChecks?.autopay,
    priceUp: state === 'active' && wentUp(id, charges),
  };
}

/** Live plans, soonest charge first, and stopped ones, latest first. */
export function sortItems(subscriptions: Subscription[], today: LocalDate, charges: Entry[]): { live: SubscriptionItem[]; stopped: SubscriptionItem[] } {
  const items = subscriptions.map((s) => subscriptionItem(s, today, charges));
  const byCharge = (a: SubscriptionItem, b: SubscriptionItem) => (a.chargeOn === b.chargeOn ? a.name.localeCompare(b.name) : a.chargeOn < b.chargeOn ? -1 : 1);
  return {
    live: items.filter((i) => i.state !== 'cancelled').sort(byCharge),
    stopped: items.filter((i) => i.state === 'cancelled').sort((a, b) => ((a.cancelledAt ?? '') > (b.cancelledAt ?? '') ? -1 : 1)),
  };
}

export type RunwayRow =
  | { kind: 'month'; month: PeriodKey }
  /** Space before the next stop. `later` is set over 14 days: "37 days later". */
  | { kind: 'gap'; height: number; later: number | null }
  | { kind: 'stop'; item: SubscriptionItem };

const BREAK_DAYS = 14;
const BREAK_HEIGHT = 44;

/** The runway under the Up next card: one stop for each other live plan, spaced by the days between them. */
export function runway(live: SubscriptionItem[], upNextId: string | null): RunwayRow[] {
  const rows: RunwayRow[] = [];
  let previous: SubscriptionItem | null = null;
  for (const item of live.filter((i) => i.id !== upNextId)) {
    if (previous) {
      const days = item.daysLeft - previous.daysLeft;
      rows.push(days > BREAK_DAYS ? { kind: 'gap', height: BREAK_HEIGHT, later: days } : { kind: 'gap', height: Math.max(8, Math.min(24, days * 3)), later: null });
    }
    if (previous?.chargeOn.slice(0, 7) !== item.chargeOn.slice(0, 7)) rows.push({ kind: 'month', month: item.chargeOn.slice(0, 7) });
    rows.push({ kind: 'stop', item });
    previous = item;
  }
  return rows;
}

/** One charge on one day. `trial`: the day a free trial ends, not paid yet. */
export type ChargeOnDay = { subscriptionId: string; name: string; initials: string; accent: WalletColorKey; on: LocalDate; amount: Paise; state: 'paid' | 'due' | 'trial' };

/**
 * Every charge from the local day `from` to `to`: those recorded in the ledger, and those still to
 * come. A refunded charge, and one of a deleted subscription, is left out.
 */
export function chargesBetween(subscriptions: Subscription[], entries: Entry[], from: LocalDate, to: LocalDate): ChargeOnDay[] {
  const known = new Map(subscriptions.map((s) => [s.id, s]));
  const row = (s: Subscription, on: LocalDate, amount: Paise, state: ChargeOnDay['state']): ChargeOnDay => ({ subscriptionId: s.id, name: s.name, ...badgeOf(s), on, amount, state });
  const recorded = new Set<string>();
  const charges: ChargeOnDay[] = [];
  for (const entry of entries) {
    const s = entry.subscription ? known.get(entry.subscription.id) : undefined;
    if (!s || !entry.subscription) continue;
    recorded.add(`${s.id} ${entry.subscription.chargeOn}`);
    if (entry.status !== 'cancelled') charges.push(row(s, entry.subscription.chargeOn, entry.amount, 'paid'));
  }
  for (const s of subscriptions) {
    if (s.state === 'cancelled') continue;
    for (let on = s.nextChargeOn; on <= to; on = nextChargeDate(on, s.cycle, s.chargeDay)) {
      if (!recorded.has(`${s.id} ${on}`)) charges.push(row(s, on, s.price, s.state === 'trial' && on === s.trialEndsOn ? 'trial' : 'due'));
    }
  }
  return charges.filter((c) => c.on >= from && c.on <= to).sort((a, b) => (a.on === b.on ? a.name.localeCompare(b.name) : a.on < b.on ? -1 : 1));
}

const lastDayOf = (month: PeriodKey) => addDays(`${nextPeriodKey(month)}-01`, -1);

export type SpendMonth = { month: PeriodKey; total: Paise; paid: Paise; charges: ChargeOnDay[]; /** One segment for each plan and state, largest first. */ parts: SpendPart[] };
export type SpendPart = { subscriptionId: string; name: string; accent: WalletColorKey; amount: Paise; paid: boolean };

/** One month: its charges, what is paid of the total, and the parts of its column. */
export function monthCharges(subscriptions: Subscription[], entries: Entry[], month: PeriodKey): SpendMonth {
  const charges = chargesBetween(subscriptions, entries, `${month}-01`, lastDayOf(month));
  const parts = new Map<string, SpendPart>();
  for (const { subscriptionId, name, accent, amount, state } of charges) {
    const key = `${subscriptionId} ${state === 'paid'}`;
    parts.set(key, { subscriptionId, name, accent, amount: amount + (parts.get(key)?.amount ?? 0), paid: state === 'paid' });
  }
  const sum = (rows: ChargeOnDay[]) => rows.reduce((total, c) => total + c.amount, 0);
  return { month, total: sum(charges), paid: sum(charges.filter((c) => c.state === 'paid')), charges, parts: [...parts.values()].sort((a, b) => b.amount - a.amount) };
}

const MONTHS_BACK = 11;
const MONTHS_AHEAD = 3;

/** The last 12 months, this one included, and the next 3 (SPEC.md section 15, Spend). */
export function subscriptionSpendSeries(subscriptions: Subscription[], entries: Entry[], today: LocalDate): SpendMonth[] {
  let month = today.slice(0, 7);
  for (let i = 0; i < MONTHS_BACK; i++) month = previousPeriodKey(month);
  return Array.from({ length: MONTHS_BACK + 1 + MONTHS_AHEAD }, () => {
    const spend = monthCharges(subscriptions, entries, month);
    month = nextPeriodKey(month);
    return spend;
  });
}

export type TrackStop = { at: string; kind: 'reminder' | 'charge'; past: boolean; /** The last reminder, when it rings as an alarm. */ alarm: boolean };
export type ReminderTrack = { stops: TrackStop[]; /** How much of the line is behind you, 0 to 1. Stops are evenly spaced. */ progress: number };

/** The reminders you set for a charge, then the charge, on one line. The daily repeats are not stops. */
export function reminderTrack(subscription: Subscription, alarmThreshold: Paise, now: string): ReminderTrack | null {
  const [charge] = upcomingCharges(subscription, dayKeyOf(now), 1);
  if (!charge || !subscription.remindersOn || subscription.reminders.length === 0) return null;
  const times = [...new Set(subscription.reminders.map((r) => atTime(addDays(charge.on, -r.daysBefore), r.time)))].sort();
  const rings = charge.trialEnd || subscription.price >= alarmThreshold;
  const lastIsFinal = subscription.reminders.some((r) => r.daysBefore <= 1);
  const stops: TrackStop[] = times.map((at, i) => ({ at, kind: 'reminder', past: at <= now, alarm: rings && lastIsFinal && i === times.length - 1 }));
  // A same-day reminder can be later than the start of the day, so the charge stop closes the day.
  stops.push({ at: atTime(charge.on, '23:59'), kind: 'charge', past: false, alarm: false });
  const next = stops.findIndex((s) => !s.past);
  if (next <= 0) return { stops, progress: 0 };
  const [from, to] = [Date.parse(stops[next - 1].at), Date.parse(stops[next].at)];
  // The charge stop is at 23:59, so the day's last minute is past it.
  return { stops, progress: Math.min(1, (next - 1 + (Date.parse(now) - from) / (to - from)) / (stops.length - 1)) };
}


/** One day with charges on the month dial. */
export type DialDay = {
  day: number;
  on: LocalDate;
  charges: ChargeOnDay[];
  total: Paise;
  /** trial: a free trial ends. due: at least one is still to come. */
  state: 'paid' | 'due' | 'trial';
  /** Neighbouring days sit on two rings by turns, so their beads do not overlap. */
  inner: boolean;
};

export function dialDays(charges: ChargeOnDay[]): DialDay[] {
  const days: DialDay[] = [];
  for (const on of [...new Set(charges.map((c) => c.on))].sort()) {
    const rows = charges.filter((c) => c.on === on);
    const day = Number(on.slice(8));
    const before = days.at(-1);
    days.push({
      day, on, charges: rows,
      total: rows.reduce((sum, c) => sum + c.amount, 0),
      state: rows.some((c) => c.state === 'trial') ? 'trial' : rows.some((c) => c.state === 'due') ? 'due' : 'paid',
      inner: before !== undefined && day - before.day === 1 && !before.inner,
    });
  }
  // The dial closes on itself, so the last day of the month sits next to the 1st. The neighbours that
  // end on it swap rings. A 31-day month with a charge every day has no such swap, and keeps one overlap.
  const last = days.at(-1);
  if (days[0]?.day === 1 && last && !last.inner && addDays(last.on, 1).endsWith('-01')) {
    let start = days.length - 1;
    while (start > 0 && days[start].day - days[start - 1].day === 1) start--;
    if (start > 0) for (const day of days.slice(start)) day.inner = !day.inner;
  }
  return days;
}
