// .scratch/bank-email/spec.md, "Fetch policy" and "Fetch triggers"; SPEC.md section 5, bank email
// fetch limits. Pure: trigger, clock and fetch state in; fetch now, wait until a time, or skip with
// a reason out. Every number lives in FETCH_LIMITS, to be tuned from real usage. The provider's own
// per-minute limit comes from mail access, so no Gmail number lives here.
import { dayEnd, dayKeyOf } from '@/lib/period';
import type { Backoff, FetchDecision, FetchTrigger, MailboxFetchState, MailFetchState } from '@/types/fetch';

const SEC = 1000;
const MIN = 60 * SEC;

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
  /** App open fetches only when the last successful fetch is older than this. */
  appOpenAfterMs: 10 * MIN,
  /** Back-off after a rate-limit error: this, doubled for each error in a row, up to the cap. */
  backoffFirstMs: SEC,
  backoffCapMs: 15 * MIN,
  /** A pending payment's follow-up fetches, after you return to bapp. */
  followUpOffsetsMs: [0, 2 * MIN, 5 * MIN, 10 * MIN] as readonly number[],
  /** Each search starts this long before the last successful fetch, so a slow email is not missed. */
  searchOverlapMs: 10 * MIN,
} as const;

/**
 * How each trigger meets the limits. `mergeGap`: `skip` drops a trigger inside the gap, `ignore`
 * fetches anyway. `softFuse`: stops at 75% of the daily fuse. `minAgeMs`: the last successful
 * fetch must be older than this. Every trigger stops at 100% of the fuse, during back-off and
 * waits for the pace. Ticket 17's Gmail-notification trigger adds a row whose gap rule waits.
 */
export type TriggerRule = { mergeGap: 'skip' | 'ignore'; softFuse: boolean; minAgeMs: number };

export const TRIGGER_RULES: Record<FetchTrigger, TriggerRule> = {
  'app-open': { mergeGap: 'skip', softFuse: false, minAgeMs: FETCH_LIMITS.appOpenAfterMs },
  refresh: { mergeGap: 'ignore', softFuse: false, minAgeMs: 0 },
  'follow-up': { mergeGap: 'skip', softFuse: true, minAgeMs: 0 },
  schedule: { mergeGap: 'skip', softFuse: true, minAgeMs: 0 },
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

export type FetchQuestion = { trigger: FetchTrigger; now: string; state: MailFetchState; mailboxId: string; unitsPerMinute: number };

/**
 * Whether one mailbox fetches for `trigger` now. Checks in order: full fuse, back-off, 75% fuse
 * (scheduled and follow-up only), merge gap, the trigger's minimum age, then the pace. The merge
 * gap counts from the last successful fetch, so a fetch that failed or paused never blocks the
 * one that finishes its work. SPEC.md section 12, clock moved backwards: a last fetch ahead of the
 * clock starts no gap, and a back-off ending further ahead than its cap is over.
 */
export function decideFetch({ trigger, now, state, mailboxId, unitsPerMinute }: FetchQuestion): FetchDecision {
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
    if (rule.mergeGap === 'skip' && age < FETCH_LIMITS.mergeGapMs) return { kind: 'skip', reason: 'merge-gap', until: shift(last, FETCH_LIMITS.mergeGapMs) };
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
