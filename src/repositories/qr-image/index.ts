/** Renders a QR string to an image file to send to a UPI app that takes the payment as a QR image, such as GPay (SPEC.md section 4). */
export interface QrImageRepository {
  /** `raw` is drawn byte for byte. Returns a file URI. */
  renderToFile(raw: string): Promise<string>;
}
