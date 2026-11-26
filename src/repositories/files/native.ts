import { File, Paths } from 'expo-file-system';

import type { FilesRepository } from './index';

/** Writes into the app's cache directory. The system may clear it, which suits a file made only to share. */
export class NativeFilesRepository implements FilesRepository {
  async writeText(name: string, contents: string): Promise<string> {
    const file = new File(Paths.cache, name);
    if (!file.exists) file.create({ intermediates: true });
    await file.write(contents);
    return file.uri;
  }
}
