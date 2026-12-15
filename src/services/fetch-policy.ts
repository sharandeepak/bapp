// .scratch/bank-email/spec.md, "Fetch policy" and "Fetch triggers"; SPEC.md section 5, bank email
// fetch limits. Pure: trigger, clock and fetch state in; fetch now, wait until a time, or skip with
// a reason out. Every number lives in FETCH_LIMITS, to be tuned from real usage. The provider's own
// per-minute limit comes from mail access, so no Gmail number lives here.
import { dayEnd, dayKeyOf, dayStart } from '@/lib/period';
import type { BackgroundFetchState, Backoff, FetchDecision, FetchTrigger, MailboxFetchState, MailFetchState } from '@/types/fetch';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;

export const FETCH_LIMITS = {
  /** Pace: each mailbox uses at most this share of the provider's per-minute limit. */
  paceShare: 0.5,
  /** The pace window. */
  paceWindowMs: MIN,
  /** Daily fuse: units per device per local day, about three times a normal day with two mailboxes. */
  dailyFuseUnits: 10_000,
  /** At this share of the fuse, scheduled and follow-up fetches stop. App open and Refresh still fetch. */
  softFuseShare: 0.75,
  /** A trigger this soon after the last successful fetch is merged into it. */
  mergeGapMs: 2 * MIN,
  /** Ticket 17: a Gmail-notification fetch that found nothing tries once more after this. */
  emptyRetryMs: MIN,
  /** App open fetches only when the last successful fetch is older than this. */
  appOpenAfterMs: 10 * MIN,
  /** Back-off after a rate-limit error: this, doubled for each error in a row, up to the cap. */
  backoffFirstMs: SEC,
  backoffCapMs: 15 * MIN,
  /** A pending payment's follow-up fetches, after you return to bapp. Only while bapp stays open. */
  followUpOffsetsMs: [0, 2 * MIN, 5 * MIN, 10 * MIN] as readonly number[],
  /** Each search starts this long before the last successful fetch, so a slow email is not missed. */
  searchOverlapMs: 10 * MIN,
  /** Schedule (ticket 15), device local time: day runs from this hour to `nightStartHour`. */
  dayStartHour: 7,
  nightStartHour: 23,
  /**
   * Schedule: every 30 minutes by day, every 2 hours at night. The repeating background job runs at
   * the same intervals. Best effort: Android may run later.
   */
  dayIntervalMs: 30 * MIN,
  nightIntervalMs: 2 * HOUR,
  /** A wake up to this long before the scheduled time still runs the schedule. */
  scheduleSlackMs: 5 * MIN,
  /** A wake waits inside itself for a wait due within this long (a Gmail retry, a gap end, a pace window). */
  wakeWaitMaxMs: 2 * MIN,
  /** A wake that waits inside itself ends by this long after it started. */
  wakeSpanMs: 4 * MIN,
} as const;

/**
 * How each trigger meets the limits. `mergeGap`: `skip` drops a trigger inside the gap, `wait` runs
 * it when the gap ends, `ignore` fetches anyway. `softFuse`: stops at 75% of the daily fuse.
 * `minAgeMs`: the last successful fetch must be older than this. Every trigger stops at 100% of the
 * fuse, during back-off and waits for the pace.
 *
 * Ticket 17: a Gmail notification means an email is there, so it is never dropped; several inside
 * one gap wait for the same end and make one fetch. Its retry comes 60 s after the fetch it repeats,
 * inside that fetch's gap, so it ignores the gap. Both start without you, like the schedule, so 75%
 * of the fuse stops them.
 */
export type TriggerRule = { mergeGap: 'skip' | 'wait' | 'ignore'; softFuse: boolean; minAgeMs: number };

export const TRIGGER_RULES: Record<FetchTrigger, TriggerRule> = {
  'app-open': { mergeGap: 'skip', softFuse: false, minAgeMs: FETCH_LIMITS.appOpenAfterMs },
  refresh: { mergeGap: 'ignore', softFuse: false, minAgeMs: 0 },
  'follow-up': { mergeGap: 'skip', softFuse: true, minAgeMs: 0 },
  schedule: { mergeGap: 'skip', softFuse: true, minAgeMs: 0 },
  gmail: { mergeGap: 'wait', softFuse: true, minAgeMs: 0 },
  retry: { mergeGap: 'ignore', softFuse: true, minAgeMs: 0 },
};

export const EMPTY_FETCH_STATE: MailFetchState = { mailboxes: {}, day: null };

export const EMPTY_MAILBOX_STATE: MailboxFetchState = { lastSuccessAt: null, read: {}, minute: null, backoff: null };

const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

/** The first moment of the next local day: when a spent fuse resets. */
export function nextLocalMidnight(now: string): string {
  return shift(dayEnd(dayKeyOf(now)), 1);
}

/** Units the device spent today (local day). Units from an earlier day count as none. */
export function unitsToday(state: MailFetchState, now: string): number {
  return state.day && state.day.key === dayKeyOf(now) ? state.day.units : 0;
}

/**
 * Whether the pace window that starts at `start` is open at `now`. A start ahead of `now` (the clock
 * moved back) is a closed window, so it never holds a mailbox for longer than a minute.
 */
function windowOpen(start: string, now: string): boolean {
  const nowMs = Date.parse(now);
  const startMs = Date.parse(start);
  return startMs <= nowMs && nowMs < startMs + FETCH_LIMITS.paceWindowMs;
}

/** Units the mailbox spent in the pace window that is still open at `now`. */
function unitsThisMinute(mailbox: MailboxFetchState, now: string): number {
  const { minute } = mailbox;
  return minute && windowOpen(minute.start, now) ? minute.units : 0;
}

/** The provider's per-minute limit times the pace share. */
export function paceUnits(unitsPerMinute: number): number {
  return unitsPerMinute * FETCH_LIMITS.paceShare;
}

/**
 * Checked before every search and read, inside a fetch too: a spent fuse stops it until local
 * midnight, and a spent pace window waits for the window to end. A call starts only while the
 * mailbox is under its pace, so a fetch passes the pace by one call's units at most.
 */
export function callGate(state: MailFetchState, mailboxId: string, now: string, unitsPerMinute: number): Exclude<FetchDecision, { kind: 'fetch' }> | null {
  if (unitsToday(state, now) >= FETCH_LIMITS.dailyFuseUnits) return { kind: 'skip', reason: 'fuse', until: nextLocalMidnight(now) };
  const mailbox = state.mailboxes[mailboxId] ?? EMPTY_MAILBOX_STATE;
  if (unitsThisMinute(mailbox, now) >= paceUnits(unitsPerMinute)) {
    return { kind: 'wait', reason: 'pace', until: shift(mailbox.minute!.start, FETCH_LIMITS.paceWindowMs) };
  }
  return null;
}

/**
 * `since`, for a trigger that waits out the merge gap (a Gmail notification): when it asked. A
 * mailbox whose last successful fetch started at or after it was already fetched for it. For a
 * retry: when its run started, so a mailbox fetched earlier in that run is not searched again.
 */
export type FetchQuestion = { trigger: FetchTrigger; now: string; state: MailFetchState; mailboxId: string; unitsPerMinute: number; since?: string };

/**
 * Whether one mailbox fetches for `trigger` now. Checks in order: full fuse, back-off, 75% fuse
 * (the automatic triggers only), merge gap, the trigger's minimum age, then the pace. The merge
 * gap counts from the last successful fetch, so a fetch that failed or paused never blocks the
 * one that finishes its work. SPEC.md section 12, clock moved backwards: a last fetch ahead of the
 * clock starts no gap, and a back-off ending further ahead than its cap is over.
 */
export function decideFetch({ trigger, now, state, mailboxId, unitsPerMinute, since }: FetchQuestion): FetchDecision {
  const rule = TRIGGER_RULES[trigger];
  const mailbox = state.mailboxes[mailboxId] ?? EMPTY_MAILBOX_STATE;
  const nowMs = Date.parse(now);
  const today = unitsToday(state, now);

  if (today >= FETCH_LIMITS.dailyFuseUnits) return { kind: 'skip', reason: 'fuse', until: nextLocalMidnight(now) };
  if (mailbox.backoff && backoffActive(mailbox.backoff, now)) return { kind: 'skip', reason: 'backoff', until: mailbox.backoff.until };
  if (rule.softFuse && today >= FETCH_LIMITS.dailyFuseUnits * FETCH_LIMITS.softFuseShare) {
    return { kind: 'skip', reason: 'fuse-soft', until: nextLocalMidnight(now) };
  }
  const last = mailbox.lastSuccessAt;
  const age = last === null ? null : nowMs - Date.parse(last);
  if (last !== null && age !== null && age >= 0) {
    const until = shift(last, FETCH_LIMITS.mergeGapMs);
    // Ticket 17: the last fetch started after the notification asked, so it was that one fetch,
    // inside its gap or after it (a wake Android ran late). Without this, two mailboxes with
    // different gap ends fetched again in turn, and a late wake started a second retry.
    // A retry's `since` is when its run started: a Gmail fetch earlier in that run searched the
    // mailbox at the same moment and keeps its own retry.
    if ((rule.mergeGap === 'wait' || trigger === 'retry') && since !== undefined && last >= since) return { kind: 'skip', reason: 'merge-gap', until };
    if (rule.mergeGap !== 'ignore' && age < FETCH_LIMITS.mergeGapMs) return { kind: rule.mergeGap, reason: 'merge-gap', until };
    if (rule.minAgeMs > 0 && age <= rule.minAgeMs) return { kind: 'skip', reason: 'recent', until: shift(last, rule.minAgeMs) };
  }
  return callGate(state, mailboxId, now, unitsPerMinute) ?? { kind: 'fetch' };
}

/**
 * Whether a back-off still holds at `now`: it ends at `until`. One that ends further ahead than the
 * cap was set before the clock moved back, and is over.
 */
export function backoffActive(backoff: Backoff, now: string): boolean {
  const left = Date.parse(backoff.until) - Date.parse(now);
  return left > 0 && left <= FETCH_LIMITS.backoffCapMs;
}

/** Back-off for the `step`th rate-limit error in a row: 1 s, 2 s, 4 s and so on, capped at 15 minutes. */
export function backoffMs(step: number): number {
  return Math.min(FETCH_LIMITS.backoffFirstMs * 2 ** (step - 1), FETCH_LIMITS.backoffCapMs);
}

/** The back-off after one more rate-limit error at `now`. */
export function nextBackoff(previous: Backoff | null, now: string): Backoff {
  const step = (previous?.step ?? 0) + 1;
  return { step, until: shift(now, backoffMs(step)) };
}

/**
 * Ticket 17, retry: when a fetch for `trigger` at `now` tries once more. Only a Gmail-notification
 * fetch that searched and read no new email does, 60 s later: Gmail's search may not have caught up
 * with the email the notification announced. A retry is never retried, and no other trigger retries.
 * `fetchedBefore`: a mailbox was already fetched for the same notification by an earlier run (its
 * gap ended sooner), and that run decided the retry.
 */
export function emptyRetryAt(trigger: FetchTrigger, found: { searched: boolean; read: number; fetchedBefore: boolean }, now: string): string | null {
  return trigger === 'gmail' && found.searched && found.read === 0 && !found.fetchedBefore ? shift(now, FETCH_LIMITS.emptyRetryMs) : null;
}

/** A pending payment's follow-up fetch times after a return to bapp at `returnAt`. */
export function followUpTimes(returnAt: string): string[] {
  return FETCH_LIMITS.followUpOffsetsMs.map((ms) => shift(returnAt, ms));
}

/** Adds `units` spent at `now` to the mailbox's pace window and the device's day. */
export function recordUnits(state: MailFetchState, mailboxId: string, units: number, now: string): MailFetchState {
  const mailbox = state.mailboxes[mailboxId] ?? EMPTY_MAILBOX_STATE;
  const { minute } = mailbox;
  const open = minute !== null && windowOpen(minute.start, now);
  return {
    mailboxes: { ...state.mailboxes, [mailboxId]: { ...mailbox, minute: open ? { start: minute.start, units: minute.units + units } : { start: now, units } } },
    day: { key: dayKeyOf(now), units: unitsToday(state, now) + units },
  };
}

export const EMPTY_BACKGROUND_STATE: BackgroundFetchState = { waits: {}, nextScheduleAt: null };

/** Whether `now` is in the day (07:00 to 23:00, device local time). */
function isDay(now: string): boolean {
  const nowMs = Date.parse(now);
  const midnight = Date.parse(dayStart(dayKeyOf(now)));
  return nowMs >= midnight + FETCH_LIMITS.dayStartHour * HOUR && nowMs < midnight + FETCH_LIMITS.nightStartHour * HOUR;
}

/**
 * Spec, fetch triggers: when the schedule fetches next after one at `now`. By day (07:00 to 23:00
 * local), 30 minutes later; at night, 2 hours later but never past 07:00, so the day starts on time.
 */
export function nextScheduleAt(now: string): string {
  if (isDay(now)) return shift(now, FETCH_LIMITS.dayIntervalMs);
  const nowMs = Date.parse(now);
  const dayFrom = Date.parse(dayStart(dayKeyOf(now))) + FETCH_LIMITS.dayStartHour * HOUR;
  const dayStarts = nowMs < dayFrom ? dayFrom : Date.parse(nextLocalMidnight(now)) + FETCH_LIMITS.dayStartHour * HOUR;
  return new Date(Math.min(nowMs + FETCH_LIMITS.nightIntervalMs, dayStarts)).toISOString();
}

/**
 * The repeating background job's interval at `now`: 30 minutes by day, 2 hours at night. The last
 * night interval ends at 07:00, as the schedule does (`nextScheduleAt`), so the day starts on time
 * rather than up to 2 hours late; it is never shorter than the day interval. The job keeps the
 * interval it was given until a wake or bapp itself finds a different one.
 */
export function repeatInterval(now: string): number {
  if (isDay(now)) return FETCH_LIMITS.dayIntervalMs;
  return Math.max(FETCH_LIMITS.dayIntervalMs, Date.parse(nextScheduleAt(now)) - Date.parse(now));
}

/**
 * Whether the schedule fetches at a wake at `now`: never scheduled, or its time came, or comes
 * within the slack. A time further ahead than the longest interval was set before the clock moved
 * back (SPEC.md section 12), and is due now rather than hours late.
 */
export function scheduleDue(nextAt: string | null, now: string): boolean {
  if (nextAt === null) return true;
  const ahead = Date.parse(nextAt) - Date.parse(now);
  return ahead <= FETCH_LIMITS.scheduleSlackMs || ahead > FETCH_LIMITS.nightIntervalMs;
}

/** The earliest paced wait, retry or gap wait the background still runs, or null. */
export function earliestWait(state: BackgroundFetchState): string | null {
  return Object.values(state.waits).reduce<string | null>((a, b) => (a === null || b < a ? b : a), null);
}

/**
 * How long a wake that started at `startedAt` waits inside itself for work due at `againAt`, or null
 * when it ends now and leaves that work to the next repeating run. One wait is at most 2 minutes,
 * and the wake ends by 4 minutes after its start.
 */
export function wakeAgainIn(againAt: string, startedAt: string, now: string): number | null {
  const wait = Date.parse(againAt) - Date.parse(now);
  if (wait > FETCH_LIMITS.wakeWaitMaxMs) return null;
  if (Date.parse(againAt) - Date.parse(startedAt) > FETCH_LIMITS.wakeSpanMs) return null;
  return Math.max(0, wait);
}
