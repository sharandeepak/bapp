import { permissionCardView } from '@/services/settings-view';
import type { PermissionState } from '@/types/device';

import { useServiceQuery } from './use-service-query';

/**
 * Camera permission for the onboarding card and Scan (SPEC.md section 10). Re-checks when the app
 * returns from system settings. `request` asks the system; a failure shows as the error state.
 */
export function useCameraPermission() {
  const { state, retry, write } = useServiceQuery<PermissionState>('camera-permission', (s) => s.payments.cameraPermission(), { foreground: true });
  const request = () => write((s) => s.payments.requestCameraPermission()).then(() => undefined, () => undefined);
  return { state, retry, request };
}

export { permissionCardView };
export type { PermissionCardView } from '@/services/settings-view';
