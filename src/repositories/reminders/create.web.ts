import type { RemindersRepository } from './index';
import { MemoryRemindersRepository } from './memory';

/** Web cannot show a reminder with the page closed, so it has none. */
export function createRemindersRepository(): RemindersRepository {
  return new MemoryRemindersRepository('unavailable', 'unavailable');
}
