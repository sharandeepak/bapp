import type { FilesRepository } from './index';
import { WebFilesRepository } from './web';

/** The web preview downloads the file through the browser. */
export function createFilesRepository(): FilesRepository {
  return new WebFilesRepository();
}
