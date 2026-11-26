import type { UpiAppsRepository } from './index';
import { MemoryUpiAppsRepository } from './memory';

/** The app's UPI launcher. PR4 swaps in the device version. */
export function createUpiAppsRepository(): UpiAppsRepository {
  return new MemoryUpiAppsRepository();
}
