import type { PermissionState } from '@/types/device';

import type { CameraRepository } from './index';

export class MemoryCameraRepository implements CameraRepository {
  constructor(
    private state: PermissionState = 'granted',
    private readonly codes: Record<string, string> = {},
  ) {}

  async permission(): Promise<PermissionState> {
    return this.state;
  }

  async requestPermission(): Promise<PermissionState> {
    return this.state;
  }

  async pickImage(): Promise<string | null> {
    return Object.keys(this.codes)[0] ?? null;
  }

  async decodeImage(uri: string): Promise<string | null> {
    return this.codes[uri] ?? null;
  }
}
