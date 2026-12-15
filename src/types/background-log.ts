// Ticket 15 follow-up: the background log, an on-device record of the last 200 background events so
// you can see on the phone whether checks run with bapp closed (Settings > Payment detection >
// Background checks). A line holds a time, an event and counts or fixed words only: never email
// text, sender names, addresses or a mailbox. The native modules write their own lines in the same
// store (modules/background-jobs BackgroundLog.kt, modules/sms-inbox BackgroundLogWriter.kt).
import type { FetchSkipReason, FetchTrigger } from './fetch';

/** What launched a background check: the repeating job, or a one-off wake (a Gmail notification, a wait). */
export type WakeLaunch = 'schedule' | 'one-off';

/** Why a background fetch fetched no mailbox: the fetch policy's reason, or no mailbox could be fetched. */
export type LogSkipReason = FetchSkipReason | 'disconnected';

/**
 * One event. Native: `gmail-matched` (the listener matched a bank's Gmail notification), `wake-asked`
 * (a wake now was asked of Android), `worker-started`, `task-ran` or `task-missing` (bapp's JS task
 * started, or none was registered), `worker-ended`, `card-asked` (a bank email debit asked the wallet
 * card to open, and whether it opened). JS: one `fetch`, `fetch-skipped`, `fetch-waiting` or
 * `fetch-failed` per trigger a wake ran, or `nothing-due`.
 */
export type BackgroundLogEvent =
  | { event: 'gmail-matched' }
  | { event: 'wake-asked' }
  | { event: 'worker-started'; launch: WakeLaunch }
  | { event: 'task-ran' }
  | { event: 'task-missing' }
  | { event: 'worker-ended'; seconds: number }
  | { event: 'fetch'; trigger: FetchTrigger; mailboxes: number; read: number; cards: number }
  | { event: 'fetch-skipped'; trigger: FetchTrigger; reason: LogSkipReason }
  | { event: 'fetch-waiting'; trigger: FetchTrigger; seconds: number }
  | { event: 'fetch-failed'; trigger: FetchTrigger }
  | { event: 'nothing-due' }
  | { event: 'card-asked'; shown: boolean };

export type BackgroundLogLine = BackgroundLogEvent & { at: string };
