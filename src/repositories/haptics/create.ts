import type { HapticsRepository } from './index';
import { NativeHapticsRepository } from './native';

export function createHapticsRepository(): HapticsRepository {
  return new NativeHapticsRepository();
}
