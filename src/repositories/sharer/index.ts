/** The system share sheet. */
export interface SharerRepository {
  isAvailable(): Promise<boolean>;
  shareFile(uri: string, mimeType: string, title?: string): Promise<void>;
}
