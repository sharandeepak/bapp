/** Reads the clipboard for "Paste UPI link". */
export interface ClipboardRepository {
  readText(): Promise<string | null>;
}
