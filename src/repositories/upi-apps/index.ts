import type { UpiAppId } from '@/types/settings';

/** Opens UPI apps (SPEC.md section 10, package names and URL schemes). */
export interface UpiAppsRepository {
  isInstalled(app: UpiAppId): Promise<boolean>;
  /** Returns false when the app could not be opened, so the screen can say "Open GPay yourself". */
  open(app: UpiAppId): Promise<boolean>;
  /**
   * Opens `app` on its payment screen with `query` (`pa=...&am=...&cu=INR`) filled in. Falls back
   * to the generic `upi://pay` link, which any UPI app can answer. False when neither opens.
   */
  openPayment(app: UpiAppId, query: string): Promise<boolean>;
}
