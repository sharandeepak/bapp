import type { UpiAppsRepository } from './index';

/** A browser cannot open UPI apps. The Pay screen falls back to "Open GPay yourself". */
export class WebUpiAppsRepository implements UpiAppsRepository {
  async isInstalled(): Promise<boolean> {
    return false;
  }

  async open(): Promise<boolean> {
    return false;
  }

  async openPayment(): Promise<boolean> {
    return false;
  }

  async sendQrImage(): Promise<boolean> {
    return false;
  }
}
