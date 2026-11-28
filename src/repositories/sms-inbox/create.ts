import type { SmsInboxRepository } from './index';
import { MemorySmsInboxRepository } from './memory';
import { nativeSmsInbox } from './native';

let shared: SmsInboxRepository | null = null;

/**
 * The real Android reader (`modules/sms-inbox`) in the custom build. Elsewhere (web, iOS, Expo Go)
 * a fake, one shared instance, so the web "Simulate bank SMS" panel pushes into the inbox the scan reads.
 */
export function createSmsInboxRepository(): SmsInboxRepository {
  shared ??= nativeSmsInbox() ?? new MemorySmsInboxRepository();
  return shared;
}
