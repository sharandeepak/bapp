import { requireOptionalNativeModule } from 'expo';

import type { PermissionState } from '@/types/device';
import { UPI_APP_IDS, type UpiAppId } from '@/types/settings';
import {
  NO_LISTENER_STATUS,
  type GmailTriggerConfig,
  type NotificationListenerStatus,
  type NotificationReaderConfig,
  type NotificationSample,
  type NotificationSignal,
} from '@/types/signals';

import { UPI_APP_TARGETS } from '@/repositories/upi-apps/apps';

import type { PaymentNotificationsRepository } from './index';

/**
 * `PaymentNotificationsModule.kt` (Name "PaymentNotifications"), present only in the Android custom
 * build. Lists cross the bridge as JSON strings, as the card's choices do. Times are epoch ms.
 */
export type PaymentNotificationsModule = {
  /** "granted" or "undetermined". */
  accessAsync(): Promise<string>;
  openAccessSettingsAsync(): Promise<void>;
  /** `{ connected, connectedAtMs, lastPaymentAtMs, lastPaymentByApp: { [app]: ms } }`. */
  statusAsync(): Promise<string>;
  /** Queue rows posted at or after `sinceMs`, oldest first: `NativeSignal[]`. */
  readSinceAsync(sinceMs: number): Promise<string>;
  /** `{ enabled, samples, packages: { [packageName]: app } }`. */
  configureAsync(json: string): Promise<void>;
  /** `NativeSample[]`, newest first. */
  listSamplesAsync(): Promise<string>;
  clearSamplesAsync(): Promise<void>;
  /** Ticket 17: `{ enabled, senderNames }`. Missing in builds made before it. */
  configureGmailAsync?(json: string): Promise<void>;
  /** Ticket 17: epoch ms of the newest Gmail request not yet taken, 0 for none. Clears it. Missing in builds made before it. */
  takeGmailRequestAsync?(): Promise<number>;
};

/** A queue row as NotificationSignalStore.kt saves it. Amount in paise. */
export type NativeSignal = {
  id: string;
  app: string;
  postedAtMs: number;
  amount: number;
  payeeUpiId: string | null;
  payeeName: string | null;
  upiRef: string | null;
};

export type NativeSample = { app: string; postedAtMs: number; title: string; body: string; parsed: boolean };

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isTextOrNull = (v: unknown): v is string | null => v === null || v === undefined || isText(v);
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isApp = (v: unknown): v is UpiAppId => typeof v === 'string' && (UPI_APP_IDS as readonly string[]).includes(v);
const iso = (ms: number) => new Date(ms).toISOString();

function jsonArray(json: string): unknown[] {
  try {
    const rows: unknown = JSON.parse(json);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

/** Parses the native queue. A malformed row is skipped rather than failing the whole scan. */
export function parseSignals(json: string): NotificationSignal[] {
  return jsonArray(json).flatMap((value) => {
    const row = value as Partial<NativeSignal> | null;
    const ok =
      row !== null && typeof row === 'object' && isText(row.id) && isApp(row.app) && isTime(row.postedAtMs) &&
      Number.isInteger(row.amount) && (row.amount ?? 0) > 0 &&
      isTextOrNull(row.payeeUpiId) && isTextOrNull(row.payeeName) && isTextOrNull(row.upiRef);
    if (!ok) return [];
    return [{
      id: row.id!,
      app: row.app as UpiAppId,
      postedAt: iso(row.postedAtMs!),
      amount: row.amount!,
      payeeUpiId: row.payeeUpiId ?? null,
      payeeName: row.payeeName ?? null,
      upiRef: row.upiRef ?? null,
    }];
  });
}

export function parseSamples(json: string): NotificationSample[] {
  return jsonArray(json).flatMap((value) => {
    const row = value as Partial<NativeSample> | null;
    const ok = row !== null && typeof row === 'object' && isApp(row.app) && isTime(row.postedAtMs) && typeof row.title === 'string' && typeof row.body === 'string';
    if (!ok) return [];
    return [{ app: row.app as UpiAppId, postedAt: iso(row.postedAtMs!), title: row.title!, body: row.body!, parsed: row.parsed === true }];
  });
}

/** Parses the listener status. Anything unreadable reads as "never connected". */
export function parseStatus(json: string): NotificationListenerStatus {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return NO_LISTENER_STATUS;
  }
  if (raw === null || typeof raw !== 'object') return NO_LISTENER_STATUS;
  const o = raw as { connected?: unknown; connectedAtMs?: unknown; lastPaymentAtMs?: unknown; lastPaymentByApp?: unknown };
  const byApp: Partial<Record<UpiAppId, string>> = {};
  if (o.lastPaymentByApp !== null && typeof o.lastPaymentByApp === 'object') {
    for (const [app, ms] of Object.entries(o.lastPaymentByApp as Record<string, unknown>)) if (isApp(app) && isTime(ms)) byApp[app] = iso(ms);
  }
  return {
    connected: o.connected === true,
    connectedAt: isTime(o.connectedAtMs) ? iso(o.connectedAtMs) : null,
    lastPaymentAt: isTime(o.lastPaymentAtMs) ? iso(o.lastPaymentAtMs) : null,
    lastPaymentByApp: byApp,
  };
}

/** The JSON `configureAsync` takes: package names map to app ids, so Kotlin needs no copy of the table. */
export function configJson(config: NotificationReaderConfig): string {
  const packages: Record<string, UpiAppId> = {};
  for (const app of config.apps) packages[UPI_APP_TARGETS[app].packageName] = app;
  return JSON.stringify({ enabled: config.enabled, samples: config.samples, packages });
}

/** The time the listener asked for a fetch, or null for 0 or anything that is not a time. */
export function parseGmailRequest(ms: unknown): string | null {
  return isTime(ms) ? iso(ms) : null;
}

const native = requireOptionalNativeModule<PaymentNotificationsModule>('PaymentNotifications');

/** The native listener. Text never crosses the bridge except opt-in masked samples. */
export class NativePaymentNotificationsRepository implements PaymentNotificationsRepository {
  constructor(private readonly module: PaymentNotificationsModule) {}

  async access(): Promise<PermissionState> {
    try {
      return (await this.module.accessAsync()) === 'granted' ? 'granted' : 'undetermined';
    } catch {
      return 'unavailable';
    }
  }

  openAccessSettings(): Promise<void> {
    return this.module.openAccessSettingsAsync();
  }

  async status(): Promise<NotificationListenerStatus> {
    return parseStatus(await this.module.statusAsync());
  }

  async readSince(isoTime: string): Promise<NotificationSignal[]> {
    const parsed = Date.parse(isoTime);
    return parseSignals(await this.module.readSinceAsync(Number.isNaN(parsed) ? 0 : parsed));
  }

  configure(config: NotificationReaderConfig): Promise<void> {
    return this.module.configureAsync(configJson(config));
  }

  async listSamples(): Promise<NotificationSample[]> {
    return parseSamples(await this.module.listSamplesAsync());
  }

  clearSamples(): Promise<void> {
    return this.module.clearSamplesAsync();
  }

  /** A build made before ticket 17 has no Gmail watch: nothing to tell it. */
  async configureGmail(config: GmailTriggerConfig): Promise<void> {
    if (!this.module.configureGmailAsync) return;
    await this.module.configureGmailAsync(JSON.stringify({ enabled: config.enabled, senderNames: config.senderNames }));
  }

  async takeGmailRequest(): Promise<string | null> {
    if (!this.module.takeGmailRequestAsync) return null;
    return parseGmailRequest(await this.module.takeGmailRequestAsync());
  }
}

/** The native listener, or null outside the Android custom build (or in a build made before it existed). */
export function nativePaymentNotifications(): NativePaymentNotificationsRepository | null {
  return native && typeof native.readSinceAsync === 'function' ? new NativePaymentNotificationsRepository(native) : null;
}
