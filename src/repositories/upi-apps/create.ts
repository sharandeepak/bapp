import type { UpiAppsRepository } from './index';
import { NativeUpiAppsRepository } from './native';

export function createUpiAppsRepository(): UpiAppsRepository {
  return new NativeUpiAppsRepository();
}
