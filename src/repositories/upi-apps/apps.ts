import type { UpiAppId } from '@/types/settings';

/** SPEC.md section 10: Android package names and URL schemes. To verify on a device. */
export const UPI_APP_TARGETS: Record<UpiAppId, { packageName: string; scheme: string }> = {
  gpay: { packageName: 'com.google.android.apps.nbu.paisa.user', scheme: 'tez://' },
  phonepe: { packageName: 'com.phonepe.app', scheme: 'phonepe://' },
  paytm: { packageName: 'net.one97.paytm', scheme: 'paytmmp://' },
  cred: { packageName: 'com.dreamplug.androidapp', scheme: 'credpay://' },
  bhim: { packageName: 'in.org.npci.upiapp', scheme: 'bhim://' },
};
