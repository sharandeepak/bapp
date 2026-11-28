import type { UpiAppId } from '@/types/settings';

import type { UpiAppsRepository } from './index';

export class MemoryUpiAppsRepository implements UpiAppsRepository {
  readonly opened: UpiAppId[] = [];
  readonly prefilled: { app: UpiAppId; query: string }[] = [];
  readonly images: { app: UpiAppId; uri: string }[] = [];

  /**
   * `prefillWorks: false` acts like an app that ignores payment links, so only `open` succeeds.
   * `imageWorks: false` acts like an app that takes no image, such as Paytm.
   */
  constructor(
    private readonly installed: UpiAppId[] = [],
    private readonly prefillWorks = true,
    private readonly imageWorks = true,
  ) {}

  async isInstalled(app: UpiAppId): Promise<boolean> {
    return this.installed.includes(app);
  }

  async open(app: UpiAppId): Promise<boolean> {
    if (!this.installed.includes(app)) return false;
    this.opened.push(app);
    return true;
  }

  async openPayment(app: UpiAppId, query: string): Promise<boolean> {
    if (!this.installed.includes(app) || !this.prefillWorks) return false;
    this.prefilled.push({ app, query });
    return true;
  }

  async sendQrImage(app: UpiAppId, uri: string): Promise<boolean> {
    if (!this.installed.includes(app) || !this.imageWorks) return false;
    this.images.push({ app, uri });
    return true;
  }
}
