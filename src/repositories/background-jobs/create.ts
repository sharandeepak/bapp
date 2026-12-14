import type { BackgroundJobsRepository } from './index';
import { MemoryBackgroundJobsRepository } from './memory';
import { nativeBackgroundJobs, NativeBackgroundJobsRepository } from './native';

let shared: BackgroundJobsRepository | null = null;

/**
 * WorkManager wakes in the Android custom build; elsewhere on a phone (Expo Go) a fake that never
 * wakes. One shared instance, so the task registers once per process.
 */
export function createBackgroundJobsRepository(): BackgroundJobsRepository {
  const native = nativeBackgroundJobs();
  shared ??= native ? new NativeBackgroundJobsRepository(native) : new MemoryBackgroundJobsRepository();
  return shared;
}
