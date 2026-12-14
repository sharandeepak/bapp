import type { MailRepository } from './index';
import { MemoryMailRepository } from './memory';

let shared: MailRepository | null = null;

/** No mailbox can connect on the phone yet: Gmail access is ticket 13. Until then, an empty fake. */
export function createMailRepository(): MailRepository {
  shared ??= new MemoryMailRepository();
  return shared;
}
