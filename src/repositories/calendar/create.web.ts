import type { CalendarRepository } from './index';
import { MemoryCalendarRepository } from './memory';

/** Web has no device calendar. */
export function createCalendarRepository(): CalendarRepository {
  return new MemoryCalendarRepository('unavailable', []);
}
