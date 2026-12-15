import type { BackgroundLogRepository } from './index';
import { MemoryBackgroundLogRepository } from './memory';
import { nativeBackgroundLog, NativeBackgroundLogRepository } from './native';

let shared: BackgroundLogRepository | null = null;

/** The native store in the Android custom build; elsewhere on a phone (Expo Go) a memory log. One per process. */
export function createBackgroundLogRepository(): BackgroundLogRepository {
  const native = nativeBackgroundLog();
  shared ??= native ? new NativeBackgroundLogRepository(native) : new MemoryBackgroundLogRepository();
  return shared;
}
