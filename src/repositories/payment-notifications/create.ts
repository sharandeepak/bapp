import { NOTIFICATION_READING } from '@/lib/features';

import type { PaymentNotificationsRepository } from './index';
import { MemoryPaymentNotificationsRepository } from './memory';
import { nativePaymentNotifications } from './native';

let shared: PaymentNotificationsRepository | null = null;

/**
 * The native listener in the Android custom build. Elsewhere (web, iOS, Expo Go) a fake, one shared
 * instance, so the web "Simulate UPI notification" panel pushes into the queue the scan reads.
 * With `NOTIFICATION_READING` off, the fake everywhere: access is `unavailable` and nothing is ever
 * read, so no caller checks, asks for or uses Notification access.
 */
export function createPaymentNotificationsRepository(): PaymentNotificationsRepository {
  shared ??= (NOTIFICATION_READING ? nativePaymentNotifications() : null) ?? new MemoryPaymentNotificationsRepository();
  return shared;
}
