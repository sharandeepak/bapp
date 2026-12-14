import type { BackgroundJobsRepository } from './index';
import { MemoryBackgroundJobsRepository } from './memory';

/** Web has no background: wakes are held and never run. */
export function createBackgroundJobsRepository(): BackgroundJobsRepository {
  return new MemoryBackgroundJobsRepository();
}
