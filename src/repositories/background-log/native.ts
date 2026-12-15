import { requireOptionalNativeModule } from 'expo';

import type { BackgroundLogEvent, BackgroundLogLine, LogSkipReason, WakeLaunch } from '@/types/background-log';
import type { FetchTrigger } from '@/types/fetch';

import type { BackgroundLogRepository } from './index';

/**
 * The log functions of the local module in `modules/background-jobs` (Kotlin, BackgroundLog.kt). The
 * store is one JSON array of line objects, `at` in epoch milliseconds.
 */
type BackgroundLogModule = {
  /** Adds one line object, given as JSON, and drops the oldest past 200. */
  appendLogAsync(json: string): Promise<void>;
  /** The JSON array of every line kept, oldest first. */
  readLogAsync(): Promise<string>;
  clearLogAsync(): Promise<void>;
};

const TRIGGERS: Record<FetchTrigger, true> = { 'app-open': true, refresh: true, 'follow-up': true, schedule: true, gmail: true, retry: true };
const REASONS: Record<LogSkipReason, true> = { fuse: true, 'fuse-soft': true, backoff: true, 'merge-gap': true, recent: true, disconnected: true };
const LAUNCHES: Record<WakeLaunch, true> = { schedule: true, 'one-off': true };

const count = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const oneOf = <T extends string>(set: Record<T, true>, value: unknown): value is T => typeof value === 'string' && Object.hasOwn(set, value);

/**
 * One stored object as a line, or null when it is not one bapp writes. Only the known fields of the
 * known events are copied, so a line never carries anything else to the screen.
 */
function parseEvent(o: Record<string, unknown>): BackgroundLogEvent | null {
  switch (o.event) {
    case 'gmail-matched':
    case 'wake-asked':
    case 'task-ran':
    case 'task-missing':
    case 'nothing-due':
      return { event: o.event };
    case 'worker-started':
      return oneOf(LAUNCHES, o.launch) ? { event: o.event, launch: o.launch } : null;
    case 'worker-ended':
      return count(o.seconds) ? { event: o.event, seconds: o.seconds } : null;
    case 'fetch':
      return oneOf(TRIGGERS, o.trigger) && count(o.mailboxes) && count(o.read) && count(o.cards) ? { event: o.event, trigger: o.trigger, mailboxes: o.mailboxes, read: o.read, cards: o.cards } : null;
    case 'fetch-skipped':
      return oneOf(TRIGGERS, o.trigger) && oneOf(REASONS, o.reason) ? { event: o.event, trigger: o.trigger, reason: o.reason } : null;
    case 'fetch-waiting':
      return oneOf(TRIGGERS, o.trigger) && count(o.seconds) ? { event: o.event, trigger: o.trigger, seconds: o.seconds } : null;
    case 'fetch-failed':
      return oneOf(TRIGGERS, o.trigger) ? { event: o.event, trigger: o.trigger } : null;
    case 'card-asked':
      return typeof o.shown === 'boolean' ? { event: o.event, shown: o.shown } : null;
    default:
      return null;
  }
}

/** The stored JSON array as lines, oldest first. Unreadable JSON is an empty log; unknown lines are left out. */
export function parseLogLines(raw: string): BackgroundLogLine[] {
  let items: unknown;
  try {
    items = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];
  const lines: BackgroundLogLine[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue;
    const o = item as Record<string, unknown>;
    if (typeof o.at !== 'number' || !Number.isFinite(o.at)) continue;
    const event = parseEvent(o);
    if (event) lines.push({ ...event, at: new Date(o.at).toISOString() });
  }
  return lines;
}

/** The background log in the shared SharedPreferences store the native modules write. */
export class NativeBackgroundLogRepository implements BackgroundLogRepository {
  constructor(private readonly native: BackgroundLogModule) {}

  async append(line: BackgroundLogLine): Promise<void> {
    try {
      await this.native.appendLogAsync(JSON.stringify({ ...line, at: Date.parse(line.at) }));
    } catch {
      // The log never stops a fetch (interface contract). The error is not kept: it says nothing new.
    }
  }

  async list(): Promise<BackgroundLogLine[]> {
    return parseLogLines(await this.native.readLogAsync());
  }

  async clear(): Promise<void> {
    await this.native.clearLogAsync();
  }
}

/** The module, or null where it is missing (iOS, Expo Go). */
export function nativeBackgroundLog(): BackgroundLogModule | null {
  return requireOptionalNativeModule<BackgroundLogModule>('BappBackgroundJobs');
}
