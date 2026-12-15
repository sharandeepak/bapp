// Runs with TZ=Asia/Kolkata (jest setup): local midnight is 18:30 UTC.
import type { BackgroundFetchState, FetchDecision, FetchTrigger, MailboxFetchState, MailFetchState } from '@/types/fetch';

import { backoffActive, earliestWait, emptyRetryAt, backoffMs, callGate, decideFetch, EMPTY_BACKGROUND_STATE, EMPTY_FETCH_STATE, followUpTimes, nextBackoff, nextLocalMidnight, nextScheduleAt, paceUnits, recordUnits, repeatInterval, scheduleDue, unitsToday, wakeAgainIn } from './fetch-policy';

const T0 = Date.parse('2026-12-14T05:00:00.000Z'); // 10:30 in India
const SEC = 1000;
const MIN = 60 * SEC;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const TODAY = '2026-12-14';
const MIDNIGHT = '2026-12-14T18:30:00.000Z';
const GMAIL = 6000;

const mailbox = (over: Partial<MailboxFetchState> = {}): MailboxFetchState => ({ lastSuccessAt: null, read: {}, minute: null, backoff: null, ...over });
const state = (mb: Partial<MailboxFetchState> = {}, dayUnits: number | null = null, dayKey = TODAY): MailFetchState => ({
  mailboxes: { mb1: mailbox(mb) },
  day: dayUnits === null ? null : { key: dayKey, units: dayUnits },
});

const FETCH: FetchDecision = { kind: 'fetch' };
const skip = (reason: string, until: string) => ({ kind: 'skip', reason, until });
const wait = (reason: string, until: string) => ({ kind: 'wait', reason, until });

// .scratch/bank-email/spec.md, "Fetch policy" and "Fetch triggers"; SPEC.md section 5, fetch limits.
describe('decideFetch', () => {
  it.each<{ case: string; trigger: FetchTrigger; now?: string; state: MailFetchState; unitsPerMinute?: number; since?: string; expected: unknown }>([
    { case: 'refresh, never fetched: fetch', trigger: 'refresh', state: EMPTY_FETCH_STATE, expected: FETCH },
    { case: 'app open, never fetched: fetch', trigger: 'app-open', state: EMPTY_FETCH_STATE, expected: FETCH },
    { case: 'a mailbox with no state yet: fetch', trigger: 'follow-up', state: { mailboxes: {}, day: null }, expected: FETCH },

    // App open: only when the last successful fetch is more than 10 minutes old.
    { case: 'app open 9:59 after the last fetch: skip, recent', trigger: 'app-open', state: state({ lastSuccessAt: at(-10 * MIN + SEC) }), expected: skip('recent', at(SEC)) },
    { case: 'app open exactly 10 minutes after: skip, recent', trigger: 'app-open', state: state({ lastSuccessAt: at(-10 * MIN) }), expected: skip('recent', at(0)) },
    { case: 'app open 10:01 after: fetch', trigger: 'app-open', state: state({ lastSuccessAt: at(-10 * MIN - SEC) }), expected: FETCH },
    { case: 'app open 1 minute after: the merge gap says so first', trigger: 'app-open', state: state({ lastSuccessAt: at(-MIN) }), expected: skip('merge-gap', at(MIN)) },

    // Merge gap: 2 minutes after the last fetch.
    { case: 'follow-up one second inside the merge gap: skip', trigger: 'follow-up', state: state({ lastSuccessAt: at(-2 * MIN + SEC) }), expected: skip('merge-gap', at(SEC)) },
    { case: 'follow-up exactly 2 minutes after: fetch', trigger: 'follow-up', state: state({ lastSuccessAt: at(-2 * MIN) }), expected: FETCH },
    { case: 'follow-up one second outside the merge gap: fetch', trigger: 'follow-up', state: state({ lastSuccessAt: at(-2 * MIN - SEC) }), expected: FETCH },
    { case: 'schedule one second inside the merge gap: skip', trigger: 'schedule', state: state({ lastSuccessAt: at(-2 * MIN + SEC) }), expected: skip('merge-gap', at(SEC)) },
    { case: 'schedule one second outside the merge gap: fetch', trigger: 'schedule', state: state({ lastSuccessAt: at(-2 * MIN - SEC) }), expected: FETCH },
    { case: 'refresh one second after the last fetch: always fetches once', trigger: 'refresh', state: state({ lastSuccessAt: at(-SEC) }), expected: FETCH },
    { case: 'refresh at the same instant as the last fetch: fetch', trigger: 'refresh', state: state({ lastSuccessAt: at(0) }), expected: FETCH },
    { case: 'follow-up at the same instant as the last fetch: skip, merge gap', trigger: 'follow-up', state: state({ lastSuccessAt: at(0) }), expected: skip('merge-gap', at(2 * MIN)) },

    // Ticket 17, Gmail notification: inside the merge gap it waits for the gap to end, never dropped.
    { case: 'gmail, never fetched: fetch', trigger: 'gmail', state: EMPTY_FETCH_STATE, expected: FETCH },
    { case: 'gmail one second inside the merge gap: wait one second', trigger: 'gmail', state: state({ lastSuccessAt: at(-2 * MIN + SEC) }), expected: wait('merge-gap', at(SEC)) },
    { case: 'gmail at the same instant as the last fetch: wait the whole gap', trigger: 'gmail', state: state({ lastSuccessAt: at(0) }), expected: wait('merge-gap', at(2 * MIN)) },
    { case: 'gmail exactly 2 minutes after: fetch', trigger: 'gmail', state: state({ lastSuccessAt: at(-2 * MIN) }), expected: FETCH },
    { case: 'gmail one second outside the merge gap: fetch', trigger: 'gmail', state: state({ lastSuccessAt: at(-2 * MIN - SEC) }), expected: FETCH },
    { case: 'gmail 3 minutes after: fetch, no minimum age beyond the gap', trigger: 'gmail', state: state({ lastSuccessAt: at(-3 * MIN) }), expected: FETCH },
    { case: 'gmail at 7,499 units: fetch', trigger: 'gmail', state: state({}, 7499), expected: FETCH },
    { case: 'gmail at exactly 75%: skip until midnight, like the other automatic triggers', trigger: 'gmail', state: state({}, 7500), expected: skip('fuse-soft', MIDNIGHT) },
    { case: 'gmail at 100%: skip until midnight', trigger: 'gmail', state: state({}, 10000), expected: skip('fuse', MIDNIGHT) },
    { case: 'gmail during back-off: skip, back-off stops every trigger', trigger: 'gmail', state: state({ backoff: { step: 1, until: at(SEC) } }), expected: skip('backoff', at(SEC)) },
    { case: 'gmail inside the gap and at the pace: the gap wait comes first', trigger: 'gmail', state: state({ lastSuccessAt: at(-MIN), minute: { start: at(-30 * SEC), units: 3000 } }), expected: wait('merge-gap', at(MIN)) },
    { case: 'gmail at the pace: wait for the minute to end', trigger: 'gmail', state: state({ minute: { start: at(-30 * SEC), units: 3000 } }), expected: wait('pace', at(30 * SEC)) },
    { case: 'clock moved back: gmail with the last fetch an hour ahead fetches', trigger: 'gmail', state: state({ lastSuccessAt: at(60 * MIN) }), expected: FETCH },
    // A mailbox fetched in full since the notification asked (`since`) was fetched for it: no second fetch.
    { case: 'gmail inside the gap of a fetch that started after it asked: skip, already fetched', trigger: 'gmail', since: at(-90 * SEC), state: state({ lastSuccessAt: at(-MIN) }), expected: skip('merge-gap', at(MIN)) },
    { case: 'gmail inside the gap of a fetch that started as it asked: skip', trigger: 'gmail', since: at(-MIN), state: state({ lastSuccessAt: at(-MIN) }), expected: skip('merge-gap', at(MIN)) },
    { case: 'gmail inside the gap of a fetch one second before it asked: wait', trigger: 'gmail', since: at(-MIN + SEC), state: state({ lastSuccessAt: at(-MIN) }), expected: wait('merge-gap', at(MIN)) },
    // A wake Android ran late, after the gap: the mailbox was still fetched for this notification.
    { case: 'gmail run after the gap of a fetch that started after it asked: skip, already fetched', trigger: 'gmail', since: at(-4 * MIN), state: state({ lastSuccessAt: at(-3 * MIN) }), expected: skip('merge-gap', at(-MIN)) },
    { case: 'gmail asked after the gap ended: fetch', trigger: 'gmail', since: at(0), state: state({ lastSuccessAt: at(-3 * MIN) }), expected: FETCH },
    { case: 'clock moved back: gmail asked an hour ahead, inside the gap: wait', trigger: 'gmail', since: at(60 * MIN), state: state({ lastSuccessAt: at(-MIN) }), expected: wait('merge-gap', at(MIN)) },
    { case: 'clock moved back: gmail asked and last fetched ahead: fetch', trigger: 'gmail', since: at(60 * MIN), state: state({ lastSuccessAt: at(61 * MIN) }), expected: FETCH },
    { case: 'follow-up ignores since: skip as before', trigger: 'follow-up', since: at(-90 * SEC), state: state({ lastSuccessAt: at(-MIN) }), expected: skip('merge-gap', at(MIN)) },

    // Ticket 17, retry: one fetch 60 s after an empty Gmail-notification fetch, inside that fetch's own gap.
    { case: 'retry 60 s after the Gmail fetch: inside its gap, still fetches', trigger: 'retry', state: state({ lastSuccessAt: at(-MIN) }), expected: FETCH },
    { case: 'retry at exactly 75%: skip until midnight', trigger: 'retry', state: state({}, 7500), expected: skip('fuse-soft', MIDNIGHT) },
    { case: 'retry during back-off: skip', trigger: 'retry', state: state({ backoff: { step: 1, until: at(SEC) } }), expected: skip('backoff', at(SEC)) },
    // `since` for a retry: when its run started. A mailbox a Gmail fetch searched earlier in the same
    // run needs no second search at that moment; that fetch keeps its own retry.
    { case: 'retry, the mailbox fetched earlier in its run: skip, already fetched', trigger: 'retry', since: at(0), state: state({ lastSuccessAt: at(0) }), expected: skip('merge-gap', at(2 * MIN)) },
    { case: 'retry, the mailbox fetched one second before its run: fetch', trigger: 'retry', since: at(0), state: state({ lastSuccessAt: at(-SEC) }), expected: FETCH },
    { case: 'clock moved back: retry with the last fetch ahead: fetch', trigger: 'retry', since: at(0), state: state({ lastSuccessAt: at(60 * MIN) }), expected: FETCH },

    // Daily fuse: 10,000 units per device per local day. 75% stops scheduled and follow-up fetches.
    { case: 'follow-up at 7,499 units: fetch', trigger: 'follow-up', state: state({}, 7499), expected: FETCH },
    { case: 'follow-up at exactly 75% (7,500): skip until midnight', trigger: 'follow-up', state: state({}, 7500), expected: skip('fuse-soft', MIDNIGHT) },
    { case: 'schedule at exactly 75%: skip until midnight', trigger: 'schedule', state: state({}, 7500), expected: skip('fuse-soft', MIDNIGHT) },
    { case: 'app open at 75%: still fetches', trigger: 'app-open', state: state({}, 7500), expected: FETCH },
    { case: 'refresh at 9,999 units: fetch', trigger: 'refresh', state: state({}, 9999), expected: FETCH },
    { case: 'refresh at exactly 100% (10,000): skip until midnight', trigger: 'refresh', state: state({}, 10000), expected: skip('fuse', MIDNIGHT) },
    { case: 'app open over 100%: skip until midnight', trigger: 'app-open', state: state({}, 12000), expected: skip('fuse', MIDNIGHT) },
    { case: 'follow-up at 100%: the full fuse is the reason', trigger: 'follow-up', state: state({}, 10000), expected: skip('fuse', MIDNIGHT) },
    { case: 'one second before local midnight, fuse spent: skip for one more second', trigger: 'refresh', now: '2026-12-14T18:29:59.000Z', state: state({}, 10000), expected: skip('fuse', MIDNIGHT) },
    { case: 'at local midnight the fuse resets: fetch', trigger: 'refresh', now: MIDNIGHT, state: state({}, 10000), expected: FETCH },
    { case: 'units spent yesterday do not count today', trigger: 'follow-up', state: state({}, 10000, '2026-12-13'), expected: FETCH },
    {
      case: 'the fuse is per device: units counted while another mailbox fetched stop this one',
      trigger: 'refresh', state: { mailboxes: { mb2: mailbox({ minute: { start: at(-30 * SEC), units: 100 } }) }, day: { key: TODAY, units: 10000 } }, expected: skip('fuse', MIDNIGHT),
    },

    // Back-off: no trigger fetches while it lasts.
    { case: 'refresh during back-off: skip until it ends', trigger: 'refresh', state: state({ backoff: { step: 1, until: at(SEC) } }), expected: skip('backoff', at(SEC)) },
    { case: 'app open during back-off: skip', trigger: 'app-open', state: state({ backoff: { step: 5, until: at(16 * SEC) } }), expected: skip('backoff', at(16 * SEC)) },
    { case: 'back-off ends exactly now: fetch', trigger: 'refresh', state: state({ backoff: { step: 1, until: at(0) } }), expected: FETCH },
    { case: 'back-off and a spent fuse: the fuse is the reason', trigger: 'refresh', state: state({ backoff: { step: 1, until: at(SEC) } }, 10000), expected: skip('fuse', MIDNIGHT) },
    { case: 'back-off ended, its step kept for the next error: fetch', trigger: 'follow-up', state: state({ backoff: { step: 3, until: at(-SEC) } }), expected: FETCH },
    {
      case: 'back-off is per mailbox: another mailbox backing off does not stop this one',
      trigger: 'refresh', state: { mailboxes: { mb1: mailbox(), mb2: mailbox({ backoff: { step: 1, until: at(SEC) } }) }, day: null }, expected: FETCH,
    },
    { case: 'back-off at the 15-minute cap: skip', trigger: 'refresh', state: state({ backoff: { step: 12, until: at(15 * MIN) } }), expected: skip('backoff', at(15 * MIN)) },

    // Pace: half the provider's per-minute limit per mailbox. Gmail's 6,000 gives 3,000.
    { case: '2,999 units in this minute: fetch', trigger: 'refresh', state: state({ minute: { start: at(-30 * SEC), units: 2999 } }), expected: FETCH },
    { case: 'exactly 3,000 units in this minute: wait for the minute to end', trigger: 'refresh', state: state({ minute: { start: at(-30 * SEC), units: 3000 } }), expected: { kind: 'wait', reason: 'pace', until: at(30 * SEC) } },
    { case: '3,000 units, minute started 59 s ago: wait one second', trigger: 'app-open', state: state({ minute: { start: at(-59 * SEC), units: 3000 } }), expected: { kind: 'wait', reason: 'pace', until: at(SEC) } },
    { case: '3,000 units, minute started exactly 60 s ago: a new minute, fetch', trigger: 'app-open', state: state({ minute: { start: at(-60 * SEC), units: 3000 } }), expected: FETCH },
    { case: 'a provider with 1,000 a minute paces at 500', trigger: 'refresh', unitsPerMinute: 1000, state: state({ minute: { start: at(-30 * SEC), units: 500 } }), expected: { kind: 'wait', reason: 'pace', until: at(30 * SEC) } },
    {
      case: 'pace is per mailbox: another mailbox at 3,000 does not hold this one',
      trigger: 'refresh', state: { mailboxes: { mb1: mailbox(), mb2: mailbox({ minute: { start: at(-30 * SEC), units: 3000 } }) }, day: null }, expected: FETCH,
    },

    // SPEC.md section 12, clock moved backwards: a time ahead of the clock holds nothing for longer than its limit.
    { case: 'clock moved back: last fetch an hour ahead, app open fetches', trigger: 'app-open', state: state({ lastSuccessAt: at(60 * MIN) }), expected: FETCH },
    { case: 'clock moved back: last fetch an hour ahead, follow-up fetches', trigger: 'follow-up', state: state({ lastSuccessAt: at(60 * MIN) }), expected: FETCH },
    { case: 'clock moved back: pace window started an hour ahead does not hold', trigger: 'refresh', state: state({ minute: { start: at(60 * MIN), units: 3000 } }), expected: FETCH },
    { case: 'clock moved back: back-off ends 2 hours ahead, past the 15-minute cap: fetch', trigger: 'refresh', state: state({ backoff: { step: 3, until: at(120 * MIN) } }), expected: FETCH },
  ])('$case', ({ trigger, now = at(0), state: s, unitsPerMinute = GMAIL, since, expected }) => {
    expect(decideFetch({ trigger, now, state: s, mailboxId: 'mb1', unitsPerMinute, since })).toEqual(expected);
  });
});

// Spec, fetch policy: on a rate-limit error wait 1 s, 2 s, 4 s and so on, capped at 15 minutes.
describe('backoffMs', () => {
  it.each([
    { step: 1, expected: SEC },
    { step: 2, expected: 2 * SEC },
    { step: 3, expected: 4 * SEC },
    { step: 4, expected: 8 * SEC },
    { step: 10, expected: 512 * SEC },
    { step: 11, expected: 15 * MIN },
    { step: 40, expected: 15 * MIN },
  ])('step $step: $expected ms', ({ step, expected }) => {
    expect(backoffMs(step)).toBe(expected);
  });
});

describe('backoffActive', () => {
  it.each([
    { case: 'ends in one second: holds', until: at(SEC), expected: true },
    { case: 'ends exactly now: over', until: at(0), expected: false },
    { case: 'ended a second ago: over', until: at(-SEC), expected: false },
    { case: 'ends at the 15-minute cap: holds', until: at(15 * MIN), expected: true },
    { case: 'ends one second past the cap (clock moved back): over', until: at(15 * MIN + SEC), expected: false },
  ])('$case', ({ until, expected }) => {
    expect(backoffActive({ step: 1, until }, at(0))).toBe(expected);
  });
});

describe('nextBackoff', () => {
  it.each([
    { case: 'first rate limit: 1 s', previous: null, expected: { step: 1, until: at(SEC) } },
    { case: 'third in a row: 4 s', previous: { step: 2, until: at(-SEC) }, expected: { step: 3, until: at(4 * SEC) } },
    { case: 'past the cap: 15 minutes', previous: { step: 11, until: at(-SEC) }, expected: { step: 12, until: at(15 * MIN) } },
  ])('$case', ({ previous, expected }) => {
    expect(nextBackoff(previous, at(0))).toEqual(expected);
  });
});

// Spec, fetch triggers: a return to bapp with a pending payment fetches at return, +2, +5 and +10 minutes.
describe('followUpTimes', () => {
  it('return, +2, +5 and +10 minutes', () => {
    expect(followUpTimes(at(0))).toEqual([at(0), at(2 * MIN), at(5 * MIN), at(10 * MIN)]);
  });
});

// Spec, mail sync step 10: record units per mailbox per minute and per device per local day.
describe('recordUnits', () => {
  it.each<{ case: string; before: MailFetchState; now: string; units: number; expected: Pick<MailFetchState, 'day'> & { minute: MailboxFetchState['minute'] } }>([
    { case: 'first units: a new minute and a new day', before: EMPTY_FETCH_STATE, now: at(0), units: 5, expected: { minute: { start: at(0), units: 5 }, day: { key: TODAY, units: 5 } } },
    { case: 'same minute: added', before: state({ minute: { start: at(-59 * SEC), units: 100 } }, 400), now: at(0), units: 60, expected: { minute: { start: at(-59 * SEC), units: 160 }, day: { key: TODAY, units: 460 } } },
    { case: 'minute ended: a new minute, the day adds up', before: state({ minute: { start: at(-60 * SEC), units: 100 } }, 400), now: at(0), units: 60, expected: { minute: { start: at(0), units: 60 }, day: { key: TODAY, units: 460 } } },
    { case: 'past local midnight: a new day', before: state({}, 9000), now: MIDNIGHT, units: 5, expected: { minute: { start: MIDNIGHT, units: 5 }, day: { key: '2026-12-15', units: 5 } } },
    { case: 'zero units: the minute opens, nothing added', before: state({}, 400), now: at(0), units: 0, expected: { minute: { start: at(0), units: 0 }, day: { key: TODAY, units: 400 } } },
    { case: 'clock moved back: a minute started ahead of the clock is replaced', before: state({ minute: { start: at(60 * MIN), units: 3000 } }, 400), now: at(0), units: 5, expected: { minute: { start: at(0), units: 5 }, day: { key: TODAY, units: 405 } } },
  ])('$case', ({ before, now, units, expected }) => {
    const after = recordUnits(before, 'mb1', units, now);
    expect({ minute: after.mailboxes.mb1.minute, day: after.day }).toEqual(expected);
  });

  it('another mailbox keeps its own minute and adds to the same day', () => {
    const after = recordUnits(state({ minute: { start: at(-10 * SEC), units: 2000 } }, 2000), 'mb2', 60, at(0));
    expect(after).toEqual({
      mailboxes: { mb1: mailbox({ minute: { start: at(-10 * SEC), units: 2000 } }), mb2: mailbox({ minute: { start: at(0), units: 60 } }) },
      day: { key: TODAY, units: 2060 },
    });
  });
});

// SPEC.md section 5, fetch limits: checked before every call, inside a running fetch too. The 75%
// fuse does not stop a running fetch; 100% stops it before its next read.
describe('callGate', () => {
  it.each<{ case: string; state: MailFetchState; now?: string; expected: unknown }>([
    { case: 'nothing spent: go on', state: EMPTY_FETCH_STATE, expected: null },
    { case: '75% of the fuse: a running fetch goes on', state: state({}, 7500), expected: null },
    { case: '9,999 units: go on', state: state({}, 9999), expected: null },
    { case: 'exactly 100%: stop until midnight', state: state({}, 10000), expected: skip('fuse', MIDNIGHT) },
    { case: '2,999 units this minute: go on', state: state({ minute: { start: at(-10 * SEC), units: 2999 } }), expected: null },
    { case: 'exactly 3,000 this minute: wait for the minute to end', state: state({ minute: { start: at(-10 * SEC), units: 3000 } }), expected: { kind: 'wait', reason: 'pace', until: at(50 * SEC) } },
    { case: 'one call past the pace (3,005): wait', state: state({ minute: { start: at(-10 * SEC), units: 3005 } }), expected: { kind: 'wait', reason: 'pace', until: at(50 * SEC) } },
    { case: 'minute ended: go on', state: state({ minute: { start: at(-60 * SEC), units: 3005 } }), expected: null },
    { case: 'back-off does not stop a call: the error that started it already ended the fetch', state: state({ backoff: { step: 1, until: at(SEC) } }), expected: null },
  ])('$case', ({ state: s, now = at(0), expected }) => {
    expect(callGate(s, 'mb1', now, GMAIL)).toEqual(expected);
  });
});

describe('paceUnits', () => {
  it.each([
    { unitsPerMinute: 6000, expected: 3000 },
    { unitsPerMinute: 1000, expected: 500 },
    { unitsPerMinute: 0, expected: 0 },
  ])('$unitsPerMinute a minute: $expected', ({ unitsPerMinute, expected }) => {
    expect(paceUnits(unitsPerMinute)).toBe(expected);
  });
});

// Spec, daily fuse: per local day, reset at local midnight (India: 18:30 UTC).
describe('nextLocalMidnight', () => {
  it.each([
    { case: 'mid-morning', now: at(0), expected: MIDNIGHT },
    { case: 'one millisecond before midnight', now: '2026-12-14T18:29:59.999Z', expected: MIDNIGHT },
    { case: 'exactly midnight: the next one', now: MIDNIGHT, expected: '2026-12-15T18:30:00.000Z' },
    { case: 'last day of the year', now: '2026-12-31T12:00:00.000Z', expected: '2026-12-31T18:30:00.000Z' },
  ])('$case', ({ now, expected }) => {
    expect(nextLocalMidnight(now)).toBe(expected);
  });
});

describe('unitsToday', () => {
  it.each([
    { case: 'nothing recorded', state: EMPTY_FETCH_STATE, now: at(0), expected: 0 },
    { case: 'today', state: state({}, 640), now: at(0), expected: 640 },
    { case: 'yesterday: none today', state: state({}, 640, '2026-12-13'), now: at(0), expected: 0 },
    { case: 'one millisecond before local midnight: still today', state: state({}, 640), now: '2026-12-14T18:29:59.999Z', expected: 640 },
    { case: 'at local midnight: a new day', state: state({}, 640), now: MIDNIGHT, expected: 0 },
  ])('$case', ({ state: s, now, expected }) => {
    expect(unitsToday(s, now)).toBe(expected);
  });
});

// Ticket 15, background fetching. Spec, fetch triggers: schedule 07:00 to 23:00 every 30 minutes,
// 23:00 to 07:00 every 2 hours, device local time. India is UTC+5:30, so 07:00 is 01:30 UTC and 23:00
// is 17:30 UTC. Night never waits past 07:00: the first day fetch is at 07:00.
describe('nextScheduleAt', () => {
  const ist = (day: string, hhmm: string) => new Date(Date.parse(`${day}T${hhmm}:00.000+05:30`)).toISOString();
  it.each<{ case: string; now: string; expected: string }>([
    { case: 'day, 10:00: 10:30', now: ist('2026-12-14', '10:00'), expected: ist('2026-12-14', '10:30') },
    { case: 'day starts, exactly 07:00: 07:30', now: ist('2026-12-14', '07:00'), expected: ist('2026-12-14', '07:30') },
    { case: 'last day minute, 22:59: 23:29', now: ist('2026-12-14', '22:59'), expected: ist('2026-12-14', '23:29') },
    { case: 'day, 22:45: 23:15, the day interval still', now: ist('2026-12-14', '22:45'), expected: ist('2026-12-14', '23:15') },
    { case: 'night starts, exactly 23:00: 01:00 the next day', now: ist('2026-12-14', '23:00'), expected: ist('2026-12-15', '01:00') },
    { case: 'night, 23:20: 01:20', now: ist('2026-12-14', '23:20'), expected: ist('2026-12-15', '01:20') },
    { case: 'night after midnight, 00:30: 02:30', now: ist('2026-12-15', '00:30'), expected: ist('2026-12-15', '02:30') },
    { case: 'night, 04:59: 06:59', now: ist('2026-12-15', '04:59'), expected: ist('2026-12-15', '06:59') },
    { case: 'night, exactly 05:00: 07:00', now: ist('2026-12-15', '05:00'), expected: ist('2026-12-15', '07:00') },
    { case: 'night, 05:30: 07:00, not 07:30', now: ist('2026-12-15', '05:30'), expected: ist('2026-12-15', '07:00') },
    { case: 'last night minute, 06:59: 07:00', now: ist('2026-12-15', '06:59'), expected: ist('2026-12-15', '07:00') },
  ])('$case', ({ now, expected }) => {
    expect(nextScheduleAt(now)).toBe(expected);
  });

  it('a whole day on the moving clock: 32 day fetches and 4 night fetches from 07:00 to 07:00', () => {
    const times: string[] = [];
    for (let t = ist('2026-12-14', '07:00'); t < ist('2026-12-15', '07:00'); t = nextScheduleAt(t)) times.push(t);
    expect(times.length).toBe(36);
    expect(times.slice(30)).toEqual([ist('2026-12-14', '22:00'), ist('2026-12-14', '22:30'), ist('2026-12-14', '23:00'), ist('2026-12-15', '01:00'), ist('2026-12-15', '03:00'), ist('2026-12-15', '05:00')]);
  });
});

// Ticket 15: whether the schedule fetches at a background wake. The repeating job and a one-off wake
// can land close together: a one-off wake that ran the schedule moves it on, so the repeating run
// after it fetches nothing. A run up to 5 minutes early still counts, so WorkManager's timing never
// costs a whole interval. A next time further ahead than the longest interval was set before the
// clock moved back (SPEC.md section 12), and is due now.
describe('scheduleDue', () => {
  it.each<{ case: string; nextAt: string | null; expected: boolean }>([
    { case: 'never scheduled: due', nextAt: null, expected: true },
    { case: 'exactly 5 minutes early: due', nextAt: at(5 * MIN), expected: true },
    { case: '5 minutes and 1 second early (a one-off wake ran it): not due', nextAt: at(5 * MIN + SEC), expected: false },
    { case: 'exactly on time: due', nextAt: at(0), expected: true },
    { case: 'an hour late (Android held the job): due', nextAt: at(-60 * MIN), expected: true },
    { case: 'exactly 2 hours ahead: not due', nextAt: at(120 * MIN), expected: false },
    { case: 'clock moved back, 2 hours and 1 second ahead: due', nextAt: at(120 * MIN + SEC), expected: true },
  ])('$case', ({ nextAt, expected }) => {
    expect(scheduleDue(nextAt, at(0))).toBe(expected);
  });
});

// Ticket 15 follow-up: the repeating job's interval, device local time. 30 minutes from 07:00 to
// 23:00, 2 hours at night (the battery choice, ADR 0002), the last night interval ending at 07:00 as
// the schedule does, never under 30 minutes. India is UTC+5:30.
describe('repeatInterval', () => {
  const ist = (day: string, hhmm: string) => new Date(Date.parse(`${day}T${hhmm}:00.000+05:30`)).toISOString();
  it.each<{ case: string; now: string; expected: number }>([
    { case: 'night, 04:59: 2 hours', now: ist('2026-12-15', '04:59'), expected: 120 * MIN },
    { case: 'night, exactly 05:00: 2 hours, ending at 07:00', now: ist('2026-12-15', '05:00'), expected: 120 * MIN },
    { case: 'night, 05:10: 110 minutes, ending at 07:00 not 07:10', now: ist('2026-12-15', '05:10'), expected: 110 * MIN },
    { case: 'night, 06:29: 31 minutes', now: ist('2026-12-15', '06:29'), expected: 31 * MIN },
    { case: 'night, exactly 06:30: 30 minutes', now: ist('2026-12-15', '06:30'), expected: 30 * MIN },
    { case: 'last night minute, 06:59: 30 minutes, never under the day interval', now: ist('2026-12-15', '06:59'), expected: 30 * MIN },
    { case: 'day starts, exactly 07:00: 30 minutes', now: ist('2026-12-15', '07:00'), expected: 30 * MIN },
    { case: 'midday, 13:00: 30 minutes', now: ist('2026-12-15', '13:00'), expected: 30 * MIN },
    { case: 'last day minute, 22:59: 30 minutes', now: ist('2026-12-15', '22:59'), expected: 30 * MIN },
    { case: 'night starts, exactly 23:00: 2 hours', now: ist('2026-12-15', '23:00'), expected: 120 * MIN },
    { case: 'after midnight, 00:30: 2 hours', now: ist('2026-12-16', '00:30'), expected: 120 * MIN },
  ])('$case', ({ now, expected }) => {
    expect(repeatInterval(now)).toBe(expected);
  });
});

// Ticket 15 follow-up: the earliest paced wait, retry or gap wait the background still runs.
describe('earliestWait', () => {
  it.each<{ case: string; state: BackgroundFetchState; expected: string | null }>([
    { case: 'nothing waiting: null', state: EMPTY_BACKGROUND_STATE, expected: null },
    { case: 'a schedule alone is not a wait: null', state: { waits: {}, nextScheduleAt: at(20 * MIN) }, expected: null },
    { case: 'a retry at +1 minute', state: { waits: { retry: at(MIN) }, nextScheduleAt: null }, expected: at(MIN) },
    { case: 'a gap wait at +2 and a pace wait at +1: +1', state: { waits: { gmail: at(2 * MIN), schedule: at(MIN) }, nextScheduleAt: null }, expected: at(MIN) },
    { case: 'an overdue wait: its time, in the past', state: { waits: { refresh: at(-MIN) }, nextScheduleAt: null }, expected: at(-MIN) },
  ])('$case', ({ state, expected }) => {
    expect(earliestWait(state)).toBe(expected);
  });
});

// Ticket 15 follow-up: a wake waits inside itself for a wait due soon (a Gmail retry, a gap end, a
// pace window), rather than booking another wake. Each wait at most 2 minutes, and the whole wake
// at most 4 minutes from its start; anything later waits for the next repeating run.
describe('wakeAgainIn', () => {
  it.each<{ case: string; againAt: string; startedAt: string; expected: number | null }>([
    { case: 'retry 60 s after the start: wait 60 s', againAt: at(MIN), startedAt: at(0), expected: MIN },
    { case: 'gap end exactly 2 minutes away: wait 2 minutes', againAt: at(2 * MIN), startedAt: at(0), expected: 2 * MIN },
    { case: '2 minutes and 1 second away: no wait, the repeating run takes it', againAt: at(2 * MIN + SEC), startedAt: at(0), expected: null },
    { case: 'due already: run again at once', againAt: at(-SEC), startedAt: at(-MIN), expected: 0 },
    { case: 'ends exactly 4 minutes after the start: wait', againAt: at(MIN), startedAt: at(-3 * MIN), expected: MIN },
    { case: 'ends 4 minutes and 1 second after the start: no wait', againAt: at(MIN + SEC), startedAt: at(-3 * MIN), expected: null },
  ])('$case', ({ againAt, startedAt, expected }) => {
    expect(wakeAgainIn(againAt, startedAt, at(0))).toBe(expected);
  });
});

// Ticket 17, fetch triggers: "Retry: a Gmail-notification fetch found nothing. One fetch 60 s later.
// No other trigger retries an empty result." Found nothing: it searched and read no new email.
describe('emptyRetryAt', () => {
  it.each<{ case: string; trigger: FetchTrigger; searched: boolean; read: number; fetchedBefore?: boolean; expected: string | null }>([
    { case: 'gmail searched and read nothing: retry 60 s later', trigger: 'gmail', searched: true, read: 0, expected: at(MIN) },
    { case: 'gmail read one email: no retry', trigger: 'gmail', searched: true, read: 1, expected: null },
    { case: 'gmail did not search (skipped or waiting): no retry', trigger: 'gmail', searched: false, read: 0, expected: null },
    { case: 'the retry itself found nothing: never a second retry', trigger: 'retry', searched: true, read: 0, expected: null },
    { case: 'schedule found nothing: no retry', trigger: 'schedule', searched: true, read: 0, expected: null },
    { case: 'refresh found nothing: no retry', trigger: 'refresh', searched: true, read: 0, expected: null },
    { case: 'app open found nothing: no retry', trigger: 'app-open', searched: true, read: 0, expected: null },
    { case: 'follow-up found nothing: no retry', trigger: 'follow-up', searched: true, read: 0, expected: null },
    // A mailbox was fetched for this notification by an earlier run, which already decided the retry.
    { case: 'gmail read nothing, another mailbox fetched for it before: no retry', trigger: 'gmail', searched: true, read: 0, fetchedBefore: true, expected: null },
  ])('$case', ({ trigger, searched, read, fetchedBefore = false, expected }) => {
    expect(emptyRetryAt(trigger, { searched, read, fetchedBefore }, at(0))).toEqual(expected);
  });
});
