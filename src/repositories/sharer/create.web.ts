import type { SharerRepository } from './index';
import { WebSharerRepository } from './web';

export function createSharerRepository(): SharerRepository {
  return new WebSharerRepository();
}
