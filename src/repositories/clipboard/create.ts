import type { ClipboardRepository } from './index';
import { NativeClipboardRepository } from './native';

export function createClipboardRepository(): ClipboardRepository {
  return new NativeClipboardRepository();
}
