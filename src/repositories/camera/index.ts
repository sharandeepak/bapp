import type { PermissionState } from '@/types/device';

/** Camera permission, gallery pick and QR decode from an image (SPEC.md section 4, step 2). */
export interface CameraRepository {
  permission(): Promise<PermissionState>;
  requestPermission(): Promise<PermissionState>;
  /** Opens the system photo picker. Returns an image URI, or null when cancelled. */
  pickImage(): Promise<string | null>;
  /** Decodes the first QR in the image. Returns its text, or null when none is found. */
  decodeImage(uri: string): Promise<string | null>;
}
