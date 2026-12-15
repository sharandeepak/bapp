import { requireOptionalNativeModule } from 'expo';
import type { PermissionResponse } from 'expo-modules-core';

import type { CardAccess, CardChoice, CardRequest, CardState } from '@/types/payments';

import type { WalletCardRepository } from './index';
import { cardRequestTimeMs } from './request';

/**
 * The card's functions in the local Expo module `modules/sms-inbox` (SmsInboxModule.kt). They stay
 * on that module so a JavaScript update keeps working on an older build. Each one is missing in
 * builds made before it existed.
 */
export type WalletCardModule = {
  cardAccessAsync?(): Promise<string>;
  requestReceiveSmsAsync?(): Promise<PermissionResponse>;
  openOverlaySettingsAsync?(): Promise<void>;
  publishCardStateAsync?(json: string): Promise<void>;
  listCardChoicesAsync?(): Promise<string>;
  removeCardChoicesAsync?(ids: string[]): Promise<void>;
  /** Takes one `NativeCardRequest` as JSON. True when the card queued it. Builds before the queue have only this. */
  showCardAsync?(json: string): Promise<boolean>;
  /** Takes a JSON array of `NativeCardRequest`, oldest first. Returns how many the card queued. */
  showCardsAsync?(json: string): Promise<number>;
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

/** A `CardRequest` as SmsInboxModule.kt reads it: the signal time in epoch milliseconds. */
export type NativeCardRequest = Omit<CardRequest, 'signalAt'> & { signalAtMs: number };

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

const native = requireOptionalNativeModule<WalletCardModule>('SmsInbox');

/** The native card: OutsideCardActivity, opened by PaymentCard.kt, reading OutsideCardStore.kt. */
export class NativeWalletCardRepository implements WalletCardRepository {
  constructor(private readonly module: WalletCardModule) {}

  async access(): Promise<CardAccess> {
    if (!this.module.cardAccessAsync) return 'unavailable';
    const access = await this.module.cardAccessAsync();
    return CARD_ACCESS.includes(access) ? (access as CardAccess) : 'unavailable';
  }

  async requestAccess(): Promise<CardAccess> {
    let access = await this.access();
    if (access === 'needs-sms' && this.module.requestReceiveSmsAsync) {
      await this.module.requestReceiveSmsAsync();
      access = await this.access();
    }
    if (access === 'needs-overlay' && this.module.openOverlaySettingsAsync) await this.module.openOverlaySettingsAsync();
    return access;
  }

  async publishState(state: CardState): Promise<void> {
    await this.module.publishCardStateAsync?.(JSON.stringify(state));
  }

  async listChoices(): Promise<CardChoice[]> {
    if (!this.module.listCardChoicesAsync) return [];
    return parseCardChoices(await this.module.listCardChoicesAsync());
  }

  async removeChoices(ids: string[]): Promise<void> {
    if (ids.length > 0) await this.module.removeCardChoicesAsync?.(ids);
  }

  async show(requests: CardRequest[]): Promise<number> {
    const sent = requests.map((request): NativeCardRequest => {
      const { signalAt: _signalAt, ...rest } = request;
      return { ...rest, signalAtMs: cardRequestTimeMs(request) };
    });
    if (sent.length === 0) return 0;
    if (this.module.showCardsAsync) {
      const queued = await this.module.showCardsAsync(JSON.stringify(sent));
      return typeof queued === 'number' && Number.isFinite(queued) ? queued : 0;
    }
    if (!this.module.showCardAsync) return 0;
    // A build before the queue: one request each, oldest first, so the newest shows last.
    let queued = 0;
    for (const one of sent) if ((await this.module.showCardAsync(JSON.stringify(one))) === true) queued += 1;
    return queued;
  }
}

/** The native card, or null outside the Android custom build. */
export function nativeWalletCard(): NativeWalletCardRepository | null {
  return native ? new NativeWalletCardRepository(native) : null;
}
