import type { QrImageRepository } from './index';
import { NativeQrImageRepository } from './native';

export function createQrImageRepository(): QrImageRepository {
  return new NativeQrImageRepository();
}
