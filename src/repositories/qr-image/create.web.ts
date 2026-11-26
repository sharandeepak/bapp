import type { QrImageRepository } from './index';
import { WebQrImageRepository } from './web';

export function createQrImageRepository(): QrImageRepository {
  return new WebQrImageRepository();
}
