import type { PhoneNotificationsRepository } from './index';
import { NativePhoneNotificationsRepository } from './native';

let shared: PhoneNotificationsRepository | null = null;

/** expo-notifications on the phone. One instance, so the answer listener and posts share setup. */
export function createPhoneNotificationsRepository(): PhoneNotificationsRepository {
  shared ??= new NativePhoneNotificationsRepository();
  return shared;
}
