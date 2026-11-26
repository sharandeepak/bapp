import type { CameraRepository } from './index';
import { MemoryCameraRepository } from './memory';

/** The app's camera helpers. PR4 swaps in the device version. */
export function createCameraRepository(): CameraRepository {
  return new MemoryCameraRepository();
}
