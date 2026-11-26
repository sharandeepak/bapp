/** Writes files to the app's cache directory, for export (SPEC.md section 8, Data). */
export interface FilesRepository {
  /** Returns the file URI. */
  writeText(name: string, contents: string): Promise<string>;
}
