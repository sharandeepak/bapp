import type { PermissionState } from '@/types/device';

import { useServiceQuery } from './use-service-query';

/**
 * READ_SMS permission for onboarding and Settings (SPEC.md section 10). `request` asks the system
 * and turns "Read bank SMS" on when granted; it rejects when the request fails. Re-checks when the
 * app returns from system settings. `unavailable` means web, iOS or Expo Go: show that payments
 * end as "Not verified". `retry` checks the permission again after an error.
 */
export function useSmsPermission() {
  const { state, retry, write } = useServiceQuery<PermissionState>('sms-permission', (s) => s.paymentDetection.smsPermission(), { foreground: true });
  const request = (): Promise<PermissionState> => write((s) => s.paymentDetection.requestSmsPermission());
  return { state, request, retry };
}
