import type { BackgroundLogLine } from '@/types/background-log';

import { BACKGROUND_LOG_LIMIT, type BackgroundLogRepository } from './index';

/** The background log for tests, web and Expo Go: kept in memory for the life of the process. */
export class MemoryBackgroundLogRepository implements BackgroundLogRepository {
  lines: BackgroundLogLine[] = [];

  async append(line: BackgroundLogLine): Promise<void> {
    this.lines = [...this.lines, { ...line }].slice(-BACKGROUND_LOG_LIMIT);
  }

  async list(): Promise<BackgroundLogLine[]> {
    return this.lines.map((line) => ({ ...line }));
  }

  async clear(): Promise<void> {
    this.lines = [];
  }
}
