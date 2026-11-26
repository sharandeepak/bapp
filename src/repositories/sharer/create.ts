import type { SharerRepository } from './index';
import { MemorySharerRepository } from './memory';

/** The app's share sheet. PR4 swaps in the device version. */
export function createSharerRepository(): SharerRepository {
  return new MemorySharerRepository();
}
