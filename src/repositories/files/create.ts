import type { FilesRepository } from './index';
import { NativeFilesRepository } from './native';

/** The app's file writer: the cache directory on the phone. */
export function createFilesRepository(): FilesRepository {
  return new NativeFilesRepository();
}
