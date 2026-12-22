import type { SmsInboxRepository } from './index';
import { MemorySmsInboxRepository } from './memory';
import { nativeSmsInbox } from './native';
import { sampleSms } from './samples';

let shared: SmsInboxRepository | null = null;

/** A development build has a sample month, so the screens that read 30 days back are not empty. */
function fakeInbox(): SmsInboxRepository {
  const inbox = new MemorySmsInboxRepository();
  return __DEV__ ? Object.assign(inbox, { sampleMonth: sampleSms }) : inbox;
}

/**
 * The real Android reader (`modules/sms-inbox`) in the custom build. Elsewhere (web, iOS, Expo Go)
 * a fake, one shared instance, so the web "Simulate bank SMS" panel pushes into the inbox the scan reads.
 */
export function createSmsInboxRepository(): SmsInboxRepository {
  shared ??= nativeSmsInbox() ?? fakeInbox();
  return shared;
}
