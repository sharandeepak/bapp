// Fetch triggers and fetch state from .scratch/bank-email/spec.md ("Fetch triggers", "Fetch policy",
// "Data") and SPEC.md section 5, bank email. Device only: kept in the `mailFetch` setting.
import type { ReadSignal } from './signals';

/**
 * What asked for a fetch. `app-open`: bapp opened or came back to the foreground. `refresh`: the
 * Refresh button. `follow-up`: a pending payment's return, +2, +5 and +10 minute fetches.
 * `schedule`: the background schedule (ticket 15). `gmail`: the Gmail app posted a notification
 * from a supported bank's sender name (ticket 17). `retry`: one fetch 60 s after a `gmail` fetch
 * that found nothing. A new trigger is a new kind and a new row in the fetch policy's trigger rules.
 */
export type FetchTrigger = 'app-open' | 'refresh' | 'follow-up' | 'schedule' | 'gmail' | 'retry';

/** Units spent in one pace window: the window starts at the first call that cost units. */
export type UnitWindow = { start: string; units: number };

/** Units spent in one local day (`key` is "2026-12-14"). */
export type DayUnits = { key: string; units: number };

/** Consecutive rate-limit errors and when the last back-off ends. */
export type Backoff = { step: number; until: string };

export type MailboxFetchState = {
  /** Start of the last fetch that searched and read everything it found. Null before the first. */
  lastSuccessAt: string | null;
  /** Message ids read inside the overlap window, with the time the provider received each. */
  read: Record<string, string>;
  /** Units this mailbox spent in its current pace window. */
  minute: UnitWindow | null;
  backoff: Backoff | null;
  /**
   * Start of the last fetch that ran this mailbox's daily discovery search in full. Missing before
   * the first one, and in fetch state saved before discovery existed.
   */
  discoveredAt?: string;
  /**
   * Banks whose debit alert in this mailbox named no account (Canara and ICICI print three digits).
   * No account can be tracked for them, so regular fetches search them by bank. Missing when none.
   */
  unnamedBanks?: string[];
};

/** Every mailbox's fetch state, and the device's units today for the daily fuse. */
export type MailFetchState = {
  mailboxes: Record<string, MailboxFetchState>;
  day: DayUnits | null;
};

/**
 * Why a trigger did not fetch now. `fuse`: the daily fuse is fully spent. `fuse-soft`: 75% of it is
 * spent, which stops scheduled and follow-up fetches. `backoff`: the provider asked bapp to slow
 * down. `merge-gap`: the last successful fetch was less than 2 minutes ago. `recent`: app open
 * within 10 minutes of the last successful fetch. A mailbox that spent its units for the minute
 * waits (`pace`) rather than skips.
 */
export type FetchSkipReason = 'fuse' | 'fuse-soft' | 'backoff' | 'merge-gap' | 'recent';

/**
 * Why a trigger waits before it fetches. `pace`: the mailbox spent its share of the provider's
 * per-minute limit. `merge-gap`: a Gmail-notification trigger inside the 2-minute merge gap runs
 * when the gap ends (ticket 17).
 */
export type FetchWaitReason = 'pace' | 'merge-gap';

/** Fetch now; wait until a time, then ask again; or skip this trigger. `until` says when the reason ends. */
export type FetchDecision =
  | { kind: 'fetch' }
  | { kind: 'wait'; reason: FetchWaitReason; until: string }
  | { kind: 'skip'; reason: FetchSkipReason; until: string };

/**
 * Ticket 15: what the background wakes still have to run, kept on the device because a wake starts a
 * new JS process. `waits`: triggers that hit a mailbox's pace or a merge gap, and a Gmail fetch's
 * retry, with when to ask again. `nextScheduleAt`: when the schedule fetches next, null before the
 * first wake. A pending payment's follow-ups never run with bapp closed (ADR 0002).
 */
export type BackgroundFetchState = {
  waits: Partial<Record<FetchTrigger, string>>;
  nextScheduleAt: string | null;
  /**
   * Ticket 17: when the newest Gmail notification the `gmail` wait runs for asked. A mailbox fetched
   * since then is not fetched again for it. Missing before the first, and in state saved before it.
   */
  gmailAt?: string;
  /** The interval the repeating background job was last given, in ms. Missing while none is held. */
  repeatMs?: number;
};

/** Ticket 15: a bank email debit waiting for the scan, with the time it was queued (the scan's cursor reads by it). */
export type QueuedEmailSignal = { signal: ReadSignal; queuedAt: string };
