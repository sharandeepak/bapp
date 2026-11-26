import type { ClipboardRepository } from './index';
import { MemoryClipboardRepository } from './memory';

/** The app's clipboard. PR4 swaps in the device version. */
export function createClipboardRepository(): ClipboardRepository {
  return new MemoryClipboardRepository();
}
