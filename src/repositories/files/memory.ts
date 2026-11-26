import type { FilesRepository } from './index';

export class MemoryFilesRepository implements FilesRepository {
  readonly written = new Map<string, string>();

  async writeText(name: string, contents: string): Promise<string> {
    this.written.set(name, contents);
    return `memory://files/${name}`;
  }
}
