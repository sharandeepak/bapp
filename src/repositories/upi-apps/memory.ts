import type { UpiAppId } from '@/types/settings';

import type { UpiAppsRepository } from './index';

export class MemoryUpiAppsRepository implements UpiAppsRepository {
  readonly opened: UpiAppId[] = [];

  constructor(private readonly installed: UpiAppId[] = []) {}

  async isInstalled(app: UpiAppId): Promise<boolean> {
    return this.installed.includes(app);
  }

  async open(app: UpiAppId): Promise<boolean> {
    if (!this.installed.includes(app)) return false;
    this.opened.push(app);
    return true;
  }
}
