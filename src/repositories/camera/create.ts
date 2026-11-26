import type { CameraRepository } from './index';
import { NativeCameraRepository } from './native';

export function createCameraRepository(): CameraRepository {
  return new NativeCameraRepository();
}
