import { Camera, scanFromURLAsync } from 'expo-camera';
import { launchImageLibraryAsync } from 'expo-image-picker';
import type { PermissionResponse } from 'expo-modules-core';

import type { PermissionState } from '@/types/device';

import type { CameraRepository } from './index';

function toState(response: PermissionResponse): PermissionState {
  return response.status === 'granted' ? 'granted' : response.status === 'denied' ? 'denied' : 'undetermined';
}

/**
 * Also the web version: expo-camera asks the browser for the camera and decodes images there.
 * A browser without camera access (insecure origin, no device) reads as `unavailable`.
 */
export class NativeCameraRepository implements CameraRepository {
  permission(): Promise<PermissionState> {
    return Camera.getCameraPermissionsAsync().then(toState, () => 'unavailable' as const);
  }

  requestPermission(): Promise<PermissionState> {
    return Camera.requestCameraPermissionsAsync().then(toState, () => 'unavailable' as const);
  }

  /** The system photo picker needs no permission (SPEC.md section 10). */
  async pickImage(): Promise<string | null> {
    const result = await launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    return result.canceled ? null : (result.assets[0]?.uri ?? null);
  }

  async decodeImage(uri: string): Promise<string | null> {
    const results = await scanFromURLAsync(uri, ['qr']);
    return results[0]?.data ?? null;
  }
}
