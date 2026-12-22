import type { PermissionState } from '@/types/device';
import type { LocalDate, ReminderAnswer } from '@/types/subscriptions';

/**
 * One notification to show at `at`. `alarm`: it rings as an alarm when Android allows exact alarms.
 * `final`: the last one before the charge, so it has no "Remind me tomorrow".
 */
export type ReminderNotification = { id: string; chargeOn: LocalDate; at: string; alarm: boolean; final: boolean; title: string; body: string };

/**
 * Subscription reminders on the phone (SPEC.md section 15). Android keeps them while bapp is
 * closed and after a restart. Web has none (`unavailable`).
 */
export interface RemindersRepository {
  /** Whether bapp may post notifications. `undetermined` while Android would still show its prompt. */
  permission(): Promise<PermissionState>;
  /** Shows Android's prompt, when Android still allows it, and returns the answer. */
  requestPermission(): Promise<PermissionState>;
  /** "Alarms & reminders". Without it a reminder still comes, but may be late and does not ring as an alarm. */
  alarmPermission(): Promise<PermissionState>;
  /** Opens Android's "Alarms & reminders" page and resolves with the state when you come back. */
  requestAlarmPermission(): Promise<PermissionState>;
  /**
   * Makes `planned` the only reminders scheduled for the subscription: adds, changes and cancels as
   * needed. A reminder already showing stays.
   */
  replace(subscriptionId: string, planned: ReminderNotification[]): Promise<void>;
  /** Drops every reminder scheduled for the subscription and every one showing. */
  cancel(subscriptionId: string): Promise<void>;
  /** Removes the reminders showing for the subscription. Scheduled ones stay. */
  dismiss(subscriptionId: string): Promise<void>;
  /**
   * Of these reminders, whose time has passed, the ids that never showed: notifications are off, the
   * phone was off at the time, or Android had stopped bapp.
   */
  unfired(reminders: { id: string; at: string }[]): Promise<string[]>;
  /**
   * Calls `listener` for each answer tapped on a reminder. A tap that opened bapp from closed
   * arrives right after subscribing. Returns the unsubscribe function.
   */
  onAnswer(listener: (answer: ReminderAnswer) => void): () => void;
  /**
   * Runs `handler` for "Keep it" and "Remind me tomorrow" tapped while bapp is closed. Call once,
   * while the JS bundle loads (the root `index.ts`), as `BackgroundJobsRepository.onWake`. A tap goes
   * to `handler` or to `onAnswer`, never both. When `handler` fails the reminder stays, to tap again,
   * and the tap is left for `onAnswer`.
   */
  onBackgroundAnswer(handler: (answer: ReminderAnswer) => Promise<void>): void;
}
