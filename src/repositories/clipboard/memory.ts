import type { ClipboardRepository } from './index';

export class MemoryClipboardRepository implements ClipboardRepository {
  constructor(public text: string | null = null) {}

  async readText(): Promise<string | null> {
    return this.text;
  }
}
