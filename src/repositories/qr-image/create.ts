import type { QrImageRepository } from './index';
import { MemoryQrImageRepository } from './memory';

/** The app's QR renderer. PR4 swaps in the device version. */
export function createQrImageRepository(): QrImageRepository {
  return new MemoryQrImageRepository();
}
