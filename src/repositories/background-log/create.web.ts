import type { BackgroundLogRepository } from './index';
import { MemoryBackgroundLogRepository } from './memory';

let shared: BackgroundLogRepository | null = null;

/** Web has no background checks: a memory log that stays empty unless a dev panel writes to it. */
export function createBackgroundLogRepository(): BackgroundLogRepository {
  shared ??= new MemoryBackgroundLogRepository();
  return shared;
}
