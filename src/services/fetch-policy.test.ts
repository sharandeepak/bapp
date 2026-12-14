// Runs with TZ=Asia/Kolkata (jest setup): local midnight is 18:30 UTC.
import type { FetchDecision, FetchTrigger, MailboxFetchState, MailFetchState } from '@/types/fetch';

import { backoffActive, backoffMs, callGate, decideFetch, EMPTY_FETCH_STATE, followUpTimes, nextBackoff, nextLocalMidnight, paceUnits, recordUnits, unitsToday } from './fetch-policy';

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

// .scratch/bank-email/spec.md, "Fetch policy" and "Fetch triggers"; SPEC.md section 5, fetch limits.
describe('decideFetch', () => {
  it.each<{ case: string; trigger: FetchTrigger; now?: string; state: MailFetchState; unitsPerMinute?: number; expected: unknown }>([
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
  ])('$case', ({ trigger, now = at(0), state: s, unitsPerMinute = GMAIL, expected }) => {
    expect(decideFetch({ trigger, now, state: s, mailboxId: 'mb1', unitsPerMinute })).toEqual(expected);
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
