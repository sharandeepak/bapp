import type { SharerRepository } from './index';

export class MemorySharerRepository implements SharerRepository {
  readonly shared: { uri: string; mimeType: string }[] = [];

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async shareFile(uri: string, mimeType: string): Promise<void> {
    this.shared.push({ uri, mimeType });
  }
}
