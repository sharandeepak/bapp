import type { PermissionState } from '@/types/device';
import type { InboxSms } from '@/types/payments';

import type { SmsInboxRepository } from './index';

/** Fake inbox for tests, web and Expo Go. `simulate` adds a message. */
export class MemorySmsInboxRepository implements SmsInboxRepository {
  private readonly messages: InboxSms[] = [];

  constructor(private state: PermissionState = 'unavailable') {}

  async permission(): Promise<PermissionState> {
    return this.state;
  }

  async requestPermission(): Promise<PermissionState> {
    return this.state;
  }

  async readSince(iso: string): Promise<InboxSms[]> {
    return this.messages
      .filter((m) => m.receivedAt >= iso)
      .sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : 0))
      .map((m) => ({ ...m }));
  }

  simulate(sms: InboxSms): void {
    this.messages.push({ ...sms });
  }

}
