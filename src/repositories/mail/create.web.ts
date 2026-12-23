import type { MailRepository } from './index';
import { MemoryMailRepository } from './memory';
import { sampleEmails } from './samples';

let shared: MailRepository | null = null;

/** The fake mailbox web uses: one connected mailbox, so "Simulate bank email" and Refresh work end to end. */
export const WEB_MAILBOX = { id: 'web', address: 'you@example.com', state: 'connected', connectedAt: '2000-01-01T00:00:00.000Z' } as const;

/** One shared instance, so the dev panel delivers into the mailbox a fetch searches. */
export function createMailRepository(): MailRepository {
  shared ??= Object.assign(new MemoryMailRepository([{ ...WEB_MAILBOX }]), __DEV__ ? { sampleMonth: sampleEmails } : {});
  return shared;
}
