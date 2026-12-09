import type { PaymentNotificationsRepository } from './index';
import { MemoryPaymentNotificationsRepository } from './memory';
import { nativePaymentNotifications } from './native';

let shared: PaymentNotificationsRepository | null = null;

/**
 * The native listener in the Android custom build. Elsewhere (web, iOS, Expo Go) a fake, one shared
 * instance, so the web "Simulate UPI notification" panel pushes into the queue the scan reads.
 */
export function createPaymentNotificationsRepository(): PaymentNotificationsRepository {
  shared ??= nativePaymentNotifications() ?? new MemoryPaymentNotificationsRepository();
  return shared;
}
