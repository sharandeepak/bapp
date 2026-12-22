import { File, Paths } from 'expo-file-system';

import type { QrImageRepository } from './index';
import { qrPng } from './png';

/** Writes the QR PNG to the cache directory. One file, replaced on each payment. */
export class NativeQrImageRepository implements QrImageRepository {
  async renderToFile(raw: string): Promise<string> {
    const file = new File(Paths.cache, 'upi-qr.png');
    file.create({ overwrite: true });
    await file.write(qrPng(raw));
    return file.uri;
  }
}
