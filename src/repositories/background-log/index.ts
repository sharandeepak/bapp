import type { BackgroundLogLine } from '@/types/background-log';

/** The log keeps this many lines; the oldest go first. The native stores use the same number. */
export const BACKGROUND_LOG_LIMIT = 200;

/**
 * The background log (ticket 15 follow-up): the last 200 background events, on the device only. In
 * the Android custom build one SharedPreferences store that the native modules write too
 * (`modules/background-jobs`, `modules/sms-inbox`); a memory fake in tests, on web and in Expo Go.
 * A line holds counts and fixed words only (`src/types/background-log.ts`).
 */
export interface BackgroundLogRepository {
  /**
   * Adds a line and drops the oldest past the limit. Never rejects: a line that cannot be written is
   * dropped, because the log is a record of fetching and must never stop one.
   */
  append(line: BackgroundLogLine): Promise<void>;
  /** Every line kept, oldest first. A line it cannot read is left out. */
  list(): Promise<BackgroundLogLine[]>;
  /** Drops every line. */
  clear(): Promise<void>;
}
