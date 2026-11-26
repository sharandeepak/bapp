import * as IntentLauncher from 'expo-intent-launcher';
import * as Linking from 'expo-linking';

import type { UpiAppId } from '@/types/settings';

import { UPI_APP_TARGETS } from './apps';
import type { UpiAppsRepository } from './index';

/**
 * Android opens the app by package (needs `<queries>` package visibility on Android 11+), then
 * falls back to its URL scheme. iOS has no package launcher, so it goes straight to the scheme.
 * Every failure becomes `false`, so the screen can say "Open GPay yourself".
 */
export class NativeUpiAppsRepository implements UpiAppsRepository {
  async isInstalled(app: UpiAppId): Promise<boolean> {
    const { packageName, scheme } = UPI_APP_TARGETS[app];
    try {
      // Throws PackageNotFoundException when the package is not installed or not visible.
      await IntentLauncher.getApplicationIconAsync(packageName);
      return true;
    } catch {
      return Linking.canOpenURL(scheme).catch(() => false);
    }
  }

  async open(app: UpiAppId): Promise<boolean> {
    const { packageName, scheme } = UPI_APP_TARGETS[app];
    try {
      IntentLauncher.openApplication(packageName);
      return true;
    } catch {
      return Linking.openURL(scheme).then(
        () => true,
        () => false,
      );
    }
  }
}
