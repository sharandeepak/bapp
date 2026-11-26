import type { FilesRepository } from './index';
import { MemoryFilesRepository } from './memory';

/** The app's file writer. PR7 swaps in the device version. */
export function createFilesRepository(): FilesRepository {
  return new MemoryFilesRepository();
}
