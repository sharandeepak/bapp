import type { FilesRepository } from './index';

/**
 * The web preview has no app file system and no file share sheet, so the file downloads through the
 * browser instead. Returns the object URL, which the page keeps for one minute.
 */
export class WebFilesRepository implements FilesRepository {
  async writeText(name: string, contents: string): Promise<string> {
    const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return url;
  }
}
