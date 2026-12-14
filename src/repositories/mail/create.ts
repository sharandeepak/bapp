import { Storage } from 'expo-sqlite/kv-store';

import type { Mailbox } from '@/types/mail';

import { GmailMailRepository } from './gmail';
import type { MailRepository } from './index';
import type { MailboxStore } from './mailbox-store';
import { MemoryMailRepository } from './memory';
import { nativeGmailAuth } from './native-auth';

let shared: MailRepository | null = null;

const MAILBOXES_KEY = 'bapp.mailboxes';

/** Connected mailboxes in expo-sqlite's key-value store: device only, outside the synced tables. */
const kvMailboxStore: MailboxStore = {
  async load() {
    const raw = await Storage.getItemAsync(MAILBOXES_KEY);
    return raw ? (JSON.parse(raw) as Mailbox[]) : [];
  },
  async save(mailboxes) {
    await Storage.setItemAsync(MAILBOXES_KEY, JSON.stringify(mailboxes));
  },
};

/**
 * Gmail in the Android custom build (`modules/gmail-auth` plus Gmail's REST API). Elsewhere on a
 * phone (Expo Go) an empty fake: no mailbox connects. One shared instance, so its token cache and
 * write queue are shared.
 */
export function createMailRepository(): MailRepository {
  const auth = nativeGmailAuth();
  shared ??= auth
    ? new GmailMailRepository({ auth, store: kvMailboxStore, http: (url, init) => fetch(url, init), now: () => new Date().toISOString() })
    : new MemoryMailRepository();
  return shared;
}
