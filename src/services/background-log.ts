// Ticket 15 follow-up, the background log (SPEC.md section 5, bank email background checks;
// .scratch/bank-email/spec.md, background). The last 200 background events, so you can see on the
// phone whether checks run with bapp closed: Settings > Payment detection > Background checks.
// Lines hold counts and fixed words only, never email text, sender names, addresses or a mailbox.
import { dayKeyOf } from '@/lib/period';
import { BACKGROUND_LOG_LIMIT, type BackgroundLogRepository } from '@/repositories/background-log';
import type { BackgroundLogEvent, BackgroundLogLine, LogSkipReason } from '@/types/background-log';
import type { FetchSkipReason, FetchTrigger } from '@/types/fetch';

import type { Clock } from './clock';
import type { MailFetchResult } from './mail-sync';

/** When several mailboxes skipped for different reasons, the line names the first of these. */
const REASON_ORDER: readonly FetchSkipReason[] = ['fuse', 'backoff', 'fuse-soft', 'merge-gap', 'recent'];

/**
 * The line for one trigger a background wake ran. A fetch when any mailbox made a Gmail call; else
 * why none did: the policy's strongest skip reason, a wait, or a lost consent. Only counts and the
 * reason are kept: mailbox ids, bank ids and every other field of the result are left out.
 */
export function fetchLogEvent(trigger: FetchTrigger, result: MailFetchResult, now: string): BackgroundLogEvent {
  const fetched = { event: 'fetch', trigger, mailboxes: result.mailboxes, read: result.read, cards: result.cards } as const;
  if (result.mailboxes > 0) return fetched;
  const reasons = Object.values(result.skipped);
  const reason = REASON_ORDER.find((r) => reasons.includes(r));
  if (reason) return { event: 'fetch-skipped', trigger, reason };
  if (result.waitUntil !== null) return { event: 'fetch-waiting', trigger, seconds: Math.max(0, Math.round((Date.parse(result.waitUntil) - Date.parse(now)) / 1000)) };
  if (result.needsReconnect.length > 0) return { event: 'fetch-skipped', trigger, reason: 'disconnected' };
  return fetched;
}

const TRIGGER_NAMES: Record<FetchTrigger, string> = {
  'app-open': 'App open',
  refresh: 'Refresh',
  'follow-up': 'Follow-up',
  schedule: 'Schedule',
  gmail: 'Gmail notification',
  retry: 'Retry',
};

const REASON_TEXT: Record<LogSkipReason, string> = {
  fuse: 'daily limit reached',
  'fuse-soft': '75% of the daily limit used',
  backoff: 'Gmail asked bapp to slow down',
  'merge-gap': 'fetched under 2 minutes ago',
  recent: 'fetched under 10 minutes ago',
  disconnected: 'Gmail disconnected',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One event in plain words. */
function eventText(line: BackgroundLogEvent): string {
  switch (line.event) {
    case 'gmail-matched':
      return 'Bank email notification seen';
    case 'wake-asked':
      return 'Asked Android for a check now';
    case 'worker-started':
      return line.launch === 'schedule' ? 'Check started by the schedule' : 'Check started by a one-off wake';
    case 'task-ran':
      return 'Background task started';
    case 'task-missing':
      return 'Background task not found, nothing fetched';
    case 'worker-ended':
      return `Check ended after ${line.seconds} s`;
    case 'fetch':
      return `${TRIGGER_NAMES[line.trigger]}: fetched ${plural(line.mailboxes, 'mailbox', 'mailboxes')}, read ${plural(line.read, 'email')}, asked ${plural(line.cards, 'card')}`;
    case 'fetch-skipped':
      return `${TRIGGER_NAMES[line.trigger]}: skipped, ${REASON_TEXT[line.reason]}`;
    case 'fetch-waiting':
      return `${TRIGGER_NAMES[line.trigger]}: waiting ${line.seconds} s`;
    case 'fetch-failed':
      return `${TRIGGER_NAMES[line.trigger]}: fetch failed`;
    case 'nothing-due':
      return 'Nothing due';
    case 'card-asked':
      return line.shown ? 'Wallet card opened' : 'Wallet card stayed shut';
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');

/** Device local time: "09:05:07" today, "13 Dec, 23:10:02" on an earlier day. */
function localTime(iso: string, today: string): string {
  const d = new Date(iso);
  const time = `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
  return dayKeyOf(iso) === today ? time : `${d.getDate()} ${MONTHS[d.getMonth()]}, ${time}`;
}

export type BackgroundLogRow = { key: string; time: string; text: string };

export type BackgroundLogView = {
  /** Background fetches since local midnight that fetched at least one mailbox. */
  todayFetches: number;
  /** False when the log is full and starts today: fetches earlier today were dropped, so the count is a floor. */
  complete: boolean;
  /** The count as shown: "12", or "12 or more" when it is a floor. */
  todayText: string;
  /** Newest first. */
  lines: BackgroundLogRow[];
};

/** The Background checks screen: today's fetch count and every line in plain words, newest first. */
export function backgroundLogView(lines: BackgroundLogLine[], now: string): BackgroundLogView {
  const today = dayKeyOf(now);
  const todayFetches = lines.filter((l) => l.event === 'fetch' && l.mailboxes > 0 && dayKeyOf(l.at) === today).length;
  const complete = lines.length < BACKGROUND_LOG_LIMIT || dayKeyOf(lines[0]!.at) !== today;
  const seen = new Map<string, number>();
  const rows = lines
    .map((line) => {
      const base = `${line.at}:${line.event}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      return { key: `${base}:${n}`, time: localTime(line.at, today), text: eventText(line) };
    })
    .reverse();
  const todayText = complete ? String(todayFetches) : `${todayFetches} or more`;
  return { todayFetches, complete, todayText, lines: rows };
}

export class BackgroundLogService {
  constructor(
    private readonly repos: { backgroundLog: BackgroundLogRepository },
    private readonly clock: Clock,
  ) {}

  async view(): Promise<BackgroundLogView> {
    return backgroundLogView(await this.repos.backgroundLog.list(), this.clock.now());
  }

  /** Clear: drops every line. Returns the empty view. */
  async clear(): Promise<BackgroundLogView> {
    await this.repos.backgroundLog.clear();
    return this.view();
  }
}
