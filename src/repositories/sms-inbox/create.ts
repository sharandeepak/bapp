import type { SmsInboxRepository } from './index';
import { MemorySmsInboxRepository } from './memory';

let shared: MemorySmsInboxRepository | null = null;

/**
 * The app's SMS inbox. A fake on every platform until PR10 adds the real Android reader.
 * One shared instance, so the web "Simulate bank SMS" panel pushes into the same inbox the scan reads.
 */
export function createSmsInboxRepository(): SmsInboxRepository {
  shared ??= new MemorySmsInboxRepository();
  return shared;
}
