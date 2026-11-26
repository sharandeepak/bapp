import type { SmsInboxRepository } from './index';
import { MemorySmsInboxRepository } from './memory';

/** The app's SMS inbox. PR5 adds the web fake; PR10 adds the real Android reader. */
export function createSmsInboxRepository(): SmsInboxRepository {
  return new MemorySmsInboxRepository();
}
