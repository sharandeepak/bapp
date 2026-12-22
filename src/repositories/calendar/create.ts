import { Platform } from 'expo-modules-core';

import type { CalendarRepository } from './index';
import { MemoryCalendarRepository } from './memory';
import { NativeCalendarRepository } from './native';

/** expo-calendar on Android; none elsewhere. */
export function createCalendarRepository(): CalendarRepository {
  return Platform.OS === 'android' ? new NativeCalendarRepository() : new MemoryCalendarRepository('unavailable', []);
}
