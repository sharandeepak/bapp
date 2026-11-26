/** Renders a QR string to an image file for the "Share QR instead" path (SPEC.md section 4). */
export interface QrImageRepository {
  /** `raw` is the scanned string byte for byte. Returns a file URI. */
  renderToFile(raw: string): Promise<string>;
}
