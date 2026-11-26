import type { UpiAppsRepository } from './index';
import { WebUpiAppsRepository } from './web';

export function createUpiAppsRepository(): UpiAppsRepository {
  return new WebUpiAppsRepository();
}
