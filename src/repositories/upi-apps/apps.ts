import type { UpiAppId } from '@/types/settings';

/**
 * SPEC.md section 10: Android package names, URL schemes, and the prefix that opens each app's
 * payment screen with a UPI query (`pa=...&am=...`) filled in. To verify on a device. BHIM has no
 * scheme of its own for payments, so it uses the generic `upi://pay?`.
 */
export const UPI_APP_TARGETS: Record<UpiAppId, { packageName: string; scheme: string; payPrefix: string }> = {
  gpay: { packageName: 'com.google.android.apps.nbu.paisa.user', scheme: 'tez://', payPrefix: 'tez://upi/pay?' },
  phonepe: { packageName: 'com.phonepe.app', scheme: 'phonepe://', payPrefix: 'phonepe://pay?' },
  paytm: { packageName: 'net.one97.paytm', scheme: 'paytmmp://', payPrefix: 'paytmmp://pay?' },
  cred: { packageName: 'com.dreamplug.androidapp', scheme: 'credpay://', payPrefix: 'credpay://upi/pay?' },
  bhim: { packageName: 'in.org.npci.upiapp', scheme: 'bhim://', payPrefix: 'upi://pay?' },
};

/** Any installed UPI app answers this. Android shows a picker unless one app is the default. */
export const GENERIC_PAY_PREFIX = 'upi://pay?';
