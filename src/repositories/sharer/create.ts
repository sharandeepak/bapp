import type { SharerRepository } from './index';
import { NativeSharerRepository } from './native';

export function createSharerRepository(): SharerRepository {
  return new NativeSharerRepository();
}
