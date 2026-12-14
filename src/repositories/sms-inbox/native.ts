import { requireOptionalNativeModule } from 'expo';
import type { PermissionResponse } from 'expo-modules-core';

import type { PermissionState } from '@/types/device';
import type { InboxSms } from '@/types/payments';

import type { SmsInboxRepository } from './index';

/**
 * One native call returns at most this many messages, so the bridge never carries a huge array.
 * `readSince` pages until a call returns fewer, so a long gap (reinstall, SMS turned on late) still
 * reads every message: the scan then moves `lastSmsScanAt` to now, and an unread one would be lost.
 */
export const READ_PAGE_SIZE = 500;

export type NativeSms = { id: string; sender: string; body: string; receivedAtMs: number };

/** The local Expo module in `modules/sms-inbox` (Kotlin). Present only in the Android custom build. */
export type SmsInboxModule = {
  getPermissionAsync(): Promise<PermissionResponse>;
  requestPermissionAsync(): Promise<PermissionResponse>;
  readSinceAsync(sinceMs: number, limit: number): Promise<NativeSms[]>;
  // The same module also holds the wallet card's functions: src/repositories/wallet-card/native.ts.
};

const native = requireOptionalNativeModule<SmsInboxModule>('SmsInbox');

function toState(response: PermissionResponse): PermissionState {
  return response.status === 'granted' ? 'granted' : response.status === 'denied' ? 'denied' : 'undetermined';
}

/** Reads the phone's SMS inbox through `content://sms/inbox`. The body is parsed by the service and never stored. */
export class NativeSmsInboxRepository implements SmsInboxRepository {
  constructor(private readonly module: SmsInboxModule) {}

  permission(): Promise<PermissionState> {
    return this.module.getPermissionAsync().then(toState, () => 'unavailable' as const);
  }

  requestPermission(): Promise<PermissionState> {
    return this.module.requestPermissionAsync().then(toState, () => 'unavailable' as const);
  }

  async readSince(iso: string): Promise<InboxSms[]> {
    const parsed = Date.parse(iso);
    let since = Number.isNaN(parsed) ? 0 : parsed;
    const seen = new Set<string>();
    const messages: InboxSms[] = [];
    for (;;) {
      const rows = await this.module.readSinceAsync(since, READ_PAGE_SIZE);
      // The next page starts at the last row's time (inclusive), so rows sharing it come back again.
      const fresh = rows.filter((row) => !seen.has(row.id));
      for (const row of fresh) {
        seen.add(row.id);
        messages.push({ id: row.id, sender: row.sender, body: row.body, receivedAt: new Date(row.receivedAtMs).toISOString() });
      }
      // A short page is the end. A full page with nothing new means over a page of SMS share one
      // millisecond; stop rather than loop.
      if (rows.length < READ_PAGE_SIZE || fresh.length === 0) return messages;
      since = rows[rows.length - 1].receivedAtMs;
    }
  }
}

/** The native reader, or null outside the Android custom build. */
export function nativeSmsInbox(): NativeSmsInboxRepository | null {
  return native ? new NativeSmsInboxRepository(native) : null;
}
