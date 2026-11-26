import type { SharerRepository } from './index';

/** The web share API takes links, not local image files, so the web preview has no file sharing. */
export class WebSharerRepository implements SharerRepository {
  async isAvailable(): Promise<boolean> {
    return false;
  }

  async shareFile(): Promise<void> {
    throw new Error('Sharing a file is not available on web');
  }
}
