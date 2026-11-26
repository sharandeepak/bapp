import type { HapticsRepository } from './index';
import { MemoryHapticsRepository } from './memory';

/** Web has no haptics. */
export function createHapticsRepository(): HapticsRepository {
  return new MemoryHapticsRepository();
}
