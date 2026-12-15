// Ticket 15 follow-up, the background log (SPEC.md section 5, bank email background checks;
// .scratch/bank-email/spec.md, background). Runs with TZ=Asia/Kolkata: at(0) is 10:30 in India.
import { BACKGROUND_LOG_LIMIT } from '@/repositories/background-log';
import { MemoryBackgroundLogRepository } from '@/repositories/background-log/memory';
import type { BackgroundLogEvent, BackgroundLogLine } from '@/types/background-log';
import type { FetchTrigger } from '@/types/fetch';

import { backgroundLogView, BackgroundLogService, fetchLogEvent } from './background-log';
import { fixedClock } from './clock';
import type { MailFetchResult } from './mail-sync';

const T0 = Date.parse('2026-12-14T05:00:00.000Z'); // 10:30 in India
const SEC = 1000;
const MIN = 60 * SEC;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const ist = (day: string, hhmm: string) => new Date(Date.parse(`${day}T${hhmm}.000+05:30`)).toISOString();

const result = (over: Partial<MailFetchResult> = {}): MailFetchResult => ({
  read: 0, queued: 0, unreadable: {}, units: 0, needsReconnect: [], skipped: {}, waitUntil: null, mailboxes: 0, cards: 0, ...over,
});

// One line per trigger a wake ran: what it fetched, or why it fetched nothing. Counts and fixed
// words only.
describe('fetchLogEvent', () => {
  it.each<{ case: string; trigger: FetchTrigger; result: MailFetchResult; expected: BackgroundLogEvent }>([
    {
      case: 'two mailboxes fetched, 3 emails read, 1 card asked',
      trigger: 'gmail', result: result({ mailboxes: 2, read: 3, queued: 1, cards: 1, units: 190 }),
      expected: { event: 'fetch', trigger: 'gmail', mailboxes: 2, read: 3, cards: 1 },
    },
    {
      case: 'one mailbox fetched and the other skipped: a fetch',
      trigger: 'schedule', result: result({ mailboxes: 1, units: 5, skipped: { mb2: 'backoff' } }),
      expected: { event: 'fetch', trigger: 'schedule', mailboxes: 1, read: 0, cards: 0 },
    },
    { case: 'every mailbox skipped at 75% of the fuse', trigger: 'schedule', result: result({ skipped: { mb1: 'fuse-soft' } }), expected: { event: 'fetch-skipped', trigger: 'schedule', reason: 'fuse-soft' } },
    {
      case: 'two reasons: the stronger one, back-off before the merge gap',
      trigger: 'schedule', result: result({ skipped: { mb1: 'merge-gap', mb2: 'backoff' } }),
      expected: { event: 'fetch-skipped', trigger: 'schedule', reason: 'backoff' },
    },
    { case: 'nothing fetched, waiting 45 s for the gap to end', trigger: 'gmail', result: result({ waitUntil: at(45 * SEC) }), expected: { event: 'fetch-waiting', trigger: 'gmail', seconds: 45 } },
    { case: 'a wait already due rounds to 0 s', trigger: 'gmail', result: result({ waitUntil: at(-SEC) }), expected: { event: 'fetch-waiting', trigger: 'gmail', seconds: 0 } },
    { case: 'the only mailbox lost consent', trigger: 'schedule', result: result({ needsReconnect: ['mb1'] }), expected: { event: 'fetch-skipped', trigger: 'schedule', reason: 'disconnected' } },
    { case: 'no mailbox at all: a fetch of none', trigger: 'retry', result: result(), expected: { event: 'fetch', trigger: 'retry', mailboxes: 0, read: 0, cards: 0 } },
  ])('$case', ({ trigger, result: fetched, expected }) => {
    expect(fetchLogEvent(trigger, fetched, at(0))).toEqual(expected);
  });

  it('never names the mailbox, even when its id is an address', () => {
    const line = fetchLogEvent('schedule', result({ skipped: { 'ravi.kumar@gmail.com': 'merge-gap' }, needsReconnect: ['ravi.kumar@gmail.com'], unreadable: { hdfc: 1 } }), at(0));
    expect(JSON.stringify(line)).not.toMatch(/ravi|gmail\.com|@|hdfc/);
  });
});

const line = (iso: string, event: BackgroundLogEvent): BackgroundLogLine => ({ ...event, at: iso });
const fetched = (iso: string, mailboxes = 1): BackgroundLogLine => line(iso, { event: 'fetch', trigger: 'schedule', mailboxes, read: 0, cards: 0 });

// Settings > Payment detection > Background checks: each line in plain words with its local time.
describe('backgroundLogView: line text', () => {
  it.each<{ case: string; event: BackgroundLogEvent; expected: string }>([
    { case: 'Gmail notification matched', event: { event: 'gmail-matched' }, expected: 'Bank email notification seen' },
    { case: 'wake asked', event: { event: 'wake-asked' }, expected: 'Asked Android for a check now' },
    { case: 'worker started by the schedule', event: { event: 'worker-started', launch: 'schedule' }, expected: 'Check started by the schedule' },
    { case: 'worker started by a one-off wake', event: { event: 'worker-started', launch: 'one-off' }, expected: 'Check started by a one-off wake' },
    { case: 'task ran', event: { event: 'task-ran' }, expected: 'Background task started' },
    { case: 'task missing', event: { event: 'task-missing' }, expected: 'Background task not found, nothing fetched' },
    { case: 'worker ended', event: { event: 'worker-ended', seconds: 4 }, expected: 'Check ended after 4 s' },
    { case: 'fetch, singular counts', event: { event: 'fetch', trigger: 'gmail', mailboxes: 1, read: 1, cards: 1 }, expected: 'Gmail notification: fetched 1 mailbox, read 1 email, asked 1 card' },
    { case: 'fetch, plural counts', event: { event: 'fetch', trigger: 'schedule', mailboxes: 2, read: 0, cards: 0 }, expected: 'Schedule: fetched 2 mailboxes, read 0 emails, asked 0 cards' },
    { case: 'skipped in the merge gap', event: { event: 'fetch-skipped', trigger: 'schedule', reason: 'merge-gap' }, expected: 'Schedule: skipped, fetched under 2 minutes ago' },
    { case: 'skipped at 75% of the fuse', event: { event: 'fetch-skipped', trigger: 'retry', reason: 'fuse-soft' }, expected: 'Retry: skipped, 75% of the daily limit used' },
    { case: 'skipped at the fuse', event: { event: 'fetch-skipped', trigger: 'schedule', reason: 'fuse' }, expected: 'Schedule: skipped, daily limit reached' },
    { case: 'skipped in back-off', event: { event: 'fetch-skipped', trigger: 'schedule', reason: 'backoff' }, expected: 'Schedule: skipped, Gmail asked bapp to slow down' },
    { case: 'skipped as recent', event: { event: 'fetch-skipped', trigger: 'app-open', reason: 'recent' }, expected: 'App open: skipped, fetched under 10 minutes ago' },
    { case: 'skipped, disconnected', event: { event: 'fetch-skipped', trigger: 'schedule', reason: 'disconnected' }, expected: 'Schedule: skipped, Gmail disconnected' },
    { case: 'waiting', event: { event: 'fetch-waiting', trigger: 'gmail', seconds: 45 }, expected: 'Gmail notification: waiting 45 s' },
    { case: 'failed', event: { event: 'fetch-failed', trigger: 'refresh' }, expected: 'Refresh: fetch failed' },
    { case: 'follow-up label', event: { event: 'fetch-failed', trigger: 'follow-up' }, expected: 'Follow-up: fetch failed' },
    { case: 'nothing due', event: { event: 'nothing-due' }, expected: 'Nothing due' },
    { case: 'card opened', event: { event: 'card-asked', shown: true }, expected: 'Wallet card opened' },
    { case: 'card kept shut', event: { event: 'card-asked', shown: false }, expected: 'Wallet card stayed shut' },
  ])('$case', ({ event, expected }) => {
    expect(backgroundLogView([line(at(0), event)], at(MIN)).lines[0]?.text).toBe(expected);
  });
});

describe('backgroundLogView: times and order', () => {
  it.each<{ case: string; lines: BackgroundLogLine[]; expected: { time: string; text: string }[] }>([
    { case: 'empty log: no lines', lines: [], expected: [] },
    {
      case: 'newest first, today with seconds, earlier days with the date',
      lines: [line(ist('2026-12-13', '23:10:02'), { event: 'nothing-due' }), line(ist('2026-12-14', '09:05:07'), { event: 'task-ran' })],
      expected: [{ time: '09:05:07', text: 'Background task started' }, { time: '13 Dec, 23:10:02', text: 'Nothing due' }],
    },
  ])('$case', ({ lines, expected }) => {
    expect(backgroundLogView(lines, at(0)).lines.map(({ time, text }) => ({ time, text }))).toEqual(expected);
  });
});

// Row keys come from the line, not its place, so a full log that drops its oldest line keeps the
// other rows' keys. Lines with the same time and event get a counter.
describe('backgroundLogView: row keys', () => {
  it.each<{ case: string; lines: BackgroundLogLine[]; expected: string[] }>([
    { case: 'empty log', lines: [], expected: [] },
    {
      case: 'time and event, newest first',
      lines: [line(at(0), { event: 'task-ran' }), line(at(SEC), { event: 'nothing-due' })],
      expected: [`${at(SEC)}:nothing-due:0`, `${at(0)}:task-ran:0`],
    },
    {
      case: 'same time and event: a counter',
      lines: [fetched(at(0)), fetched(at(0))],
      expected: [`${at(0)}:fetch:1`, `${at(0)}:fetch:0`],
    },
  ])('$case', ({ lines, expected }) => {
    expect(backgroundLogView(lines, at(0)).lines.map((row) => row.key)).toEqual(expected);
  });

  it('dropping the oldest line keeps the other keys', () => {
    const lines = [line(at(0), { event: 'task-ran' }), line(at(SEC), { event: 'nothing-due' }), line(at(2 * SEC), { event: 'task-ran' })];
    const before = backgroundLogView(lines, at(0)).lines.map((row) => row.key);
    const after = backgroundLogView(lines.slice(1), at(0)).lines.map((row) => row.key);
    expect(after).toEqual(before.slice(0, 2));
  });
});

// Today's count: background fetches that fetched at least one mailbox since local midnight. When the
// log is full and its oldest line is from today, older fetches today were dropped: the count is a floor.
describe('backgroundLogView: fetches today', () => {
  it.each<{ case: string; lines: BackgroundLogLine[]; expected: { todayFetches: number; complete: boolean; todayText: string } }>([
    { case: 'empty log', lines: [], expected: { todayFetches: 0, complete: true, todayText: '0' } },
    {
      case: 'counts fetches since local midnight only',
      lines: [fetched(ist('2026-12-13', '23:59:59')), fetched(ist('2026-12-14', '00:00:00')), fetched(ist('2026-12-14', '10:00:00'))],
      expected: { todayFetches: 2, complete: true, todayText: '2' },
    },
    {
      case: 'a fetch of no mailbox, a skip and a wait are not fetches',
      lines: [fetched(at(0), 0), line(at(0), { event: 'fetch-skipped', trigger: 'schedule', reason: 'merge-gap' }), line(at(0), { event: 'fetch-waiting', trigger: 'gmail', seconds: 30 }), fetched(at(0), 2)],
      expected: { todayFetches: 1, complete: true, todayText: '1' },
    },
    {
      case: 'full log, oldest line from today: a floor',
      lines: Array.from({ length: BACKGROUND_LOG_LIMIT }, (_, i) => fetched(at(-i * SEC))).reverse(),
      expected: { todayFetches: BACKGROUND_LOG_LIMIT, complete: false, todayText: `${BACKGROUND_LOG_LIMIT} or more` },
    },
    {
      case: 'full log, oldest line from yesterday: exact',
      lines: [fetched(ist('2026-12-13', '23:00:00')), ...Array.from({ length: BACKGROUND_LOG_LIMIT - 1 }, (_, i) => fetched(at(-i * SEC))).reverse()],
      expected: { todayFetches: BACKGROUND_LOG_LIMIT - 1, complete: true, todayText: String(BACKGROUND_LOG_LIMIT - 1) },
    },
  ])('$case', ({ lines, expected }) => {
    const view = backgroundLogView(lines, at(0));
    expect({ todayFetches: view.todayFetches, complete: view.complete, todayText: view.todayText }).toEqual(expected);
  });
});

describe('BackgroundLogService', () => {
  it('view reads the log; clear empties it and returns the empty view', async () => {
    const repo = new MemoryBackgroundLogRepository();
    await repo.append(fetched(at(-MIN)));
    const service = new BackgroundLogService({ backgroundLog: repo }, fixedClock(at(0)));
    expect((await service.view()).todayFetches).toBe(1);
    expect(await service.clear()).toEqual({ todayFetches: 0, complete: true, todayText: '0', lines: [] });
    expect(await repo.list()).toEqual([]);
  });

  it(`keeps the last ${BACKGROUND_LOG_LIMIT} lines`, async () => {
    const repo = new MemoryBackgroundLogRepository();
    for (let i = 0; i <= BACKGROUND_LOG_LIMIT; i += 1) await repo.append(fetched(at(i * SEC)));
    const lines = await repo.list();
    expect({ length: lines.length, first: lines[0]?.at }).toEqual({ length: BACKGROUND_LOG_LIMIT, first: at(SEC) });
  });
});
