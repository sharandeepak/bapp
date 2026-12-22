import { Platform } from 'expo-modules-core';

import type { RemindersRepository } from './index';
import { MemoryRemindersRepository } from './memory';
import { bootTimeModule, NativeRemindersRepository } from './native';

let shared: RemindersRepository | null = null;

/** expo-notifications on Android; none elsewhere. One instance, so a tap is answered once. */
export function createRemindersRepository(): RemindersRepository {
  shared ??= Platform.OS === 'android' ? new NativeRemindersRepository(bootTimeModule()) : new MemoryRemindersRepository('unavailable', 'unavailable');
  return shared;
}
