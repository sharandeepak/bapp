import type { QrImageRepository } from './index';
import { qrPng, toBase64 } from './png';

/** Web has no app cache directory: the "file" is a PNG data URI. */
export class WebQrImageRepository implements QrImageRepository {
  async renderToFile(raw: string): Promise<string> {
    return `data:image/png;base64,${toBase64(qrPng(raw))}`;
  }
}
