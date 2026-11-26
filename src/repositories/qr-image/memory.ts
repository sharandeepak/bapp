import type { QrImageRepository } from './index';

export class MemoryQrImageRepository implements QrImageRepository {
  async renderToFile(raw: string): Promise<string> {
    return `memory://qr/${encodeURIComponent(raw)}.png`;
  }
}
