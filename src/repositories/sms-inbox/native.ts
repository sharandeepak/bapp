import { requireOptionalNativeModule } from 'expo';
import type { PermissionResponse } from 'expo-modules-core';

import type { PermissionState } from '@/types/device';
import type { CardAccess, CardChoice, CardState, InboxSms } from '@/types/payments';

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
  // Outside-payment card (SPEC.md section 5). Missing in builds made before the card existed.
  cardAccessAsync?(): Promise<string>;
  requestReceiveSmsAsync?(): Promise<PermissionResponse>;
  openOverlaySettingsAsync?(): Promise<void>;
  publishCardStateAsync?(json: string): Promise<void>;
  listCardChoicesAsync?(): Promise<string>;
  removeCardChoicesAsync?(ids: string[]): Promise<void>;
};

/** A choice as OutsideCardStore.kt saves it: times in epoch milliseconds. */
export type NativeCardChoice = {
  id: string;
  amount: number;
  upiRef: string | null;
  payeeUpiId: string | null;
  receivedAtMs: number;
  walletId: string | null;
  by: 'auto' | 'user';
  decidedAtMs: number;
};

const CARD_ACCESS: readonly string[] = ['needs-sms', 'needs-overlay', 'ready'] satisfies CardAccess[];

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isTextOrNull = (v: unknown): v is string | null => v === null || isText(v);
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Parses the native choices JSON. A malformed row is skipped rather than failing the whole scan. */
export function parseCardChoices(json: string): CardChoice[] {
  let rows: unknown;
  try {
    rows = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row: Partial<NativeCardChoice>) => {
    const ok =
      row !== null && typeof row === 'object' &&
      isText(row.id) && Number.isInteger(row.amount) && (row.amount ?? 0) > 0 &&
      isTextOrNull(row.upiRef ?? null) && isTextOrNull(row.payeeUpiId ?? null) && isTextOrNull(row.walletId ?? null) &&
      (row.by === 'auto' || row.by === 'user') && isTime(row.receivedAtMs) && isTime(row.decidedAtMs);
    if (!ok) return [];
    return [{
      id: row.id!,
      amount: row.amount!,
      upiRef: row.upiRef ?? null,
      payeeUpiId: row.payeeUpiId ?? null,
      receivedAt: new Date(row.receivedAtMs!).toISOString(),
      walletId: row.walletId ?? null,
      by: row.by!,
      decidedAt: new Date(row.decidedAtMs!).toISOString(),
    }];
  });
}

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

  async cardAccess(): Promise<CardAccess> {
    if (!this.module.cardAccessAsync) return 'unavailable';
    const access = await this.module.cardAccessAsync();
    return CARD_ACCESS.includes(access) ? (access as CardAccess) : 'unavailable';
  }

  async requestCardAccess(): Promise<CardAccess> {
    let access = await this.cardAccess();
    if (access === 'needs-sms' && this.module.requestReceiveSmsAsync) {
      await this.module.requestReceiveSmsAsync();
      access = await this.cardAccess();
    }
    if (access === 'needs-overlay' && this.module.openOverlaySettingsAsync) await this.module.openOverlaySettingsAsync();
    return access;
  }

  async publishCardState(state: CardState): Promise<void> {
    await this.module.publishCardStateAsync?.(JSON.stringify(state));
  }

  async listCardChoices(): Promise<CardChoice[]> {
    if (!this.module.listCardChoicesAsync) return [];
    return parseCardChoices(await this.module.listCardChoicesAsync());
  }

  async removeCardChoices(ids: string[]): Promise<void> {
    if (ids.length > 0) await this.module.removeCardChoicesAsync?.(ids);
  }
}

/** The native reader, or null outside the Android custom build. */
export function nativeSmsInbox(): NativeSmsInboxRepository | null {
  return native ? new NativeSmsInboxRepository(native) : null;
}
