// SPEC.md section 8, Settings > Data: export every table as JSON to the share sheet, and reset the
// app behind a two-step confirm.
import { dayKeyOf } from '@/lib/period';
import type { SettingKey, Settings } from '@/types/settings';

import type { Repositories, ServiceDeps } from './index';
import type { MailSyncService } from './mail-sync';
import { DEFAULT_SETTINGS } from './settings-service';

/** Bumped when the export layout changes, so a later import can tell versions apart. */
export const EXPORT_FORMAT = 1;
export const EXPORT_MIME_TYPE = 'application/json';

export type ExportFile = {
  app: 'bapp';
  format: number;
  exportedAt: string;
  tables: Record<string, unknown[]>;
};

export type ExportResult = {
  fileName: string;
  uri: string;
  /** False when the platform has no share sheet (web): the file was saved or downloaded instead. */
  shared: boolean;
};

/**
 * Settings that never leave the phone in an export. `unreadableEmails` holds masked email text,
 * which only Share sample sends (SPEC.md section 5, bank email privacy). `unsupportedBanks` names
 * emails in your mailbox, device-only like the rest of the bank email state. `emailQueue` and
 * `backgroundFetch` are working state for the next scan and the background wakes (ticket 15).
 */
const NOT_EXPORTED: readonly string[] = ['unreadableEmails', 'unsupportedBanks', 'emailQueue', 'backgroundFetch'] satisfies SettingKey[];

const exported = (row: unknown) => !NOT_EXPORTED.includes((row as { key?: string }).key ?? '');

/** The JSON document an export writes. Pretty printed so a person can read it. */
export function buildExport(tables: Record<string, unknown[]>, exportedAt: string): string {
  const kept = tables.settings ? { ...tables, settings: tables.settings.filter(exported) } : tables;
  const file: ExportFile = { app: 'bapp', format: EXPORT_FORMAT, exportedAt, tables: kept };
  return JSON.stringify(file, null, 2);
}

/** "bapp-export-2026-11-26.json", dated in the device's local time zone. */
export function exportFileName(nowIso: string): string {
  return `bapp-export-${dayKeyOf(nowIso)}.json`;
}

/**
 * Reset needs two confirms (SPEC.md section 8). `idle`: nothing shown. `confirm`: first question.
 * `final`: last chance, the next confirm deletes everything.
 */
export type ResetStep = 'idle' | 'confirm' | 'final';
export type ResetAction = 'start' | 'continue' | 'cancel';

/** Moves the reset confirm along. `continue` from `final` stays on `final`: the caller runs the reset. */
export function nextResetStep(step: ResetStep, action: ResetAction): ResetStep {
  if (action === 'cancel') return 'idle';
  if (action === 'start') return step === 'idle' ? 'confirm' : step;
  if (step === 'confirm' || step === 'final') return 'final';
  return 'idle';
}

/** `onboardedAt` goes last: writing it sends the app back to onboarding, so every other key is already reset. */
const RESET_ORDER: SettingKey[] = [...(Object.keys(DEFAULT_SETTINGS) as SettingKey[]).filter((key) => key !== 'onboardedAt'), 'onboardedAt'];

export class DataService {
  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
    private readonly mailSync: Pick<MailSyncService, 'settle' | 'forget'>,
  ) {}

  /** Writes every table to a JSON file and opens the share sheet. On web the file is downloaded instead. */
  async exportJson(): Promise<ExportResult> {
    const now = this.deps.clock.now();
    const tables = await this.repos.maintenance.exportAll();
    const fileName = exportFileName(now);
    const uri = await this.repos.files.writeText(fileName, buildExport(tables, now));
    const canShare = await this.repos.sharer.isAvailable();
    if (canShare) await this.repos.sharer.shareFile(uri, EXPORT_MIME_TYPE, 'Export wallets');
    return { fileName, uri, shared: canShare };
  }

  /**
   * Deletes every wallet, entry, merchant memory, payment signal and setting, then writes each
   * setting's default so open screens (theme, haptics, the root layout's onboarding guard) re-read at
   * once. The app lands on onboarding because `onboardedAt` is null again.
   *
   * Device stores outside the database go too (architecture review bug 5): connected mailboxes and
   * their access, fetch state and queued email signals, notification samples, the background wakes
   * and the background log. Unreadable-email
   * counts are a setting. Revoking runs first: if it fails, nothing is deleted.
   */
  async reset(): Promise<void> {
    // A fetch already running ends first, so it never writes after the reset.
    await this.mailSync.settle();
    await this.repos.mail.disconnectAll();
    await this.repos.paymentNotifications.clearSamples();
    // A fetch started while the mailboxes were being revoked ends here, before the defaults are written.
    await this.mailSync.forget();
    await this.repos.maintenance.resetAll();
    // Ticket 09: the SQLite reset already deletes `tracked_accounts`; this clears any other store.
    await this.repos.trackedAccounts.clear();
    await this.repos.backgroundLog.clear();
    for (const key of RESET_ORDER) {
      await this.deps.settings.set(key, DEFAULT_SETTINGS[key] as Settings[typeof key]);
    }
    this.deps.events.emit({ type: 'wallets-changed' });
    this.deps.events.emit({ type: 'entries-changed', walletIds: [] });
    this.deps.events.emit({ type: 'review-changed' });
    this.deps.events.emit({ type: 'accounts-changed' });
  }
}
