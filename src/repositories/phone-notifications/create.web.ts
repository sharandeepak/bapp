import type { PhoneNotificationsRepository } from './index';
import { MemoryPhoneNotificationsRepository } from './memory';

/** Web posts no notifications: the new-account question waits in Settings. */
export function createPhoneNotificationsRepository(): PhoneNotificationsRepository {
  return new MemoryPhoneNotificationsRepository('unavailable');
}
