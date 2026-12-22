// Subscription types from SPEC.md section 15. Money is integer paise. A charge date is a local
// day, because a plan charges on a day, not at a time.
import type { Paise, WalletColorKey } from './ledger';
import type { UpiAppId } from './settings';

/** A day in the device's time zone, "2026-12-16". */
export type LocalDate = string;

export type SubscriptionState = 'trial' | 'active' | 'cancelled';

export type BillingCycle = 'weekly' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';
export const BILLING_CYCLES: readonly BillingCycle[] = ['weekly', 'monthly', 'quarterly', 'half_yearly', 'yearly'];

export type PayMethod = 'upi_autopay' | 'card' | 'app_store' | 'other';
export const PAY_METHODS: readonly PayMethod[] = ['upi_autopay', 'card', 'app_store', 'other'];

/** One reminder before a charge: `time` is local, "09:00". */
export type ReminderOffset = { daysBefore: number; time: string };

/** The two steps that stop a UPI AutoPay plan: the plan with the merchant, and the mandate in the UPI app. */
export type CancelChecks = { merchant: boolean; autopay: boolean };

export type Subscription = {
  id: string;
  name: string;
  /** The entry in the quick-add list, when picked from it. */
  serviceKey: string | null;
  state: SubscriptionState;
  /** Per cycle. For a trial, the price after the trial. */
  price: Paise;
  cycle: BillingCycle;
  /** The day of the month it charges on, 1 to 31, kept when a short month moves a charge. Weekly: 1 (Monday) to 7. */
  chargeDay: number;
  /** For a trial, the day the trial ends. */
  nextChargeOn: LocalDate;
  trialEndsOn: LocalDate | null;
  payMethod: PayMethod;
  /** The app that holds the mandate, for UPI AutoPay. */
  upiApp: UpiAppId | null;
  walletId: string;
  remindersOn: boolean;
  reminders: ReminderOffset[];
  /** "Keep it" was answered for this charge date. */
  keptChargeOn: LocalDate | null;
  cancelledAt: string | null;
  cancelChecks: CancelChecks | null;
  /** detected: reserved for plans bapp finds by itself. Every subscription is added by hand today. */
  source: 'manual' | 'detected';
  createdAt: string;
  updatedAt: string;
};

/** What the add and edit form saves. */
export type SubscriptionInput = {
  name: string;
  serviceKey: string | null;
  price: Paise;
  cycle: BillingCycle;
  /** The first charge. With `trial` it is the day the trial ends. */
  nextChargeOn: LocalDate;
  trial: boolean;
  payMethod: PayMethod;
  upiApp: UpiAppId | null;
  /** Null takes the "Other" wallet. */
  walletId: string | null;
  /** Null takes the default reminders from Settings. */
  reminders: ReminderOffset[] | null;
};

/** One service in the quick-add list. */
export type QuickAddService = {
  key: string;
  name: string;
  /** One or two letters for its circle. bapp ships no brand logos. */
  initials: string;
  accent: WalletColorKey;
  cycle: BillingCycle;
  /** A usual price to start from. You check it before you save. */
  price: Paise;
};

/** A reminder the plan wants on the phone. `alarm`: it rings as an alarm. */
export type PlannedReminder = {
  chargeOn: LocalDate;
  /** ISO 8601 UTC. */
  at: string;
  /** offset: one you set. repeat: the 09:00 one each day until you answer. */
  kind: 'offset' | 'repeat';
  /** The last one before the charge. */
  final: boolean;
  alarm: boolean;
};

/** What the calendar shows for one charge. An empty `alertMinutes` means no alerts. */
export type ChargeEvent = {
  title: string;
  day: LocalDate;
  /** Minutes before the event starts, for each alert. */
  alertMinutes: number[];
};

/**
 * What this phone holds for one charge (`subscription_device`): the reminders scheduled and the
 * calendar event. Never syncs: a new phone rebuilds it.
 */
export type ChargeOnDevice = {
  subscriptionId: string;
  chargeOn: LocalDate;
  /** Reminders scheduled on the phone, soonest first. One whose time passed stays until the charge does. */
  reminders: ScheduledReminder[];
  /** The time of a reminder that could not fire, for the "Missed reminder" banner. */
  missedAt: string | null;
  eventId: string | null;
  /** The event as last written. Null when none is. */
  event: ChargeEvent | null;
  /** You deleted the event by hand, so bapp does not add it again for this charge. */
  eventGone: boolean;
};

export type ScheduledReminder = {
  id: string;
  at: string;
  alarm: boolean;
  title: string;
  body: string;
  /** Its time passed and bapp checked whether it fired. */
  checked: boolean;
};

/** What you tapped on a reminder. `open`: the notification itself. */
export type ReminderAnswer = {
  subscriptionId: string;
  chargeOn: LocalDate;
  answer: 'keep' | 'cancelled' | 'tomorrow' | 'open';
};

/**
 * Whether what a reminder needs is allowed. `unavailable`: this platform has no reminders (web).
 * Android does not tell bapp its battery setting, so Settings shows that row with a button only.
 */
export type ReminderHealth = {
  notifications: 'ok' | 'off' | 'unavailable';
  alarms: 'ok' | 'off' | 'unavailable';
};
export type ReminderHealthFix = keyof ReminderHealth | 'battery';

/** A calendar bapp may write to. */
export type DeviceCalendar = {
  id: string;
  name: string;
  /** False for a calendar kept on this phone only. */
  syncs: boolean;
};
