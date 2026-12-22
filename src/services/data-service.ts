// SPEC.md section 8, Settings > Data: export every table as JSON to the share sheet.
import { dayKeyOf } from '@/lib/period';
import type { SettingKey } from '@/types/settings';

import type { Repositories, ServiceDeps } from './index';

/**
 * Bumped when the export layout changes, so a later import can tell versions apart. 2: the
 * merchant memory tables are gone.
 */
export const EXPORT_FORMAT = 2;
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
 * `calendarId` and `alarmsAsked` describe this phone.
 */
const NOT_EXPORTED: readonly string[] = ['unreadableEmails', 'unsupportedBanks', 'emailQueue', 'backgroundFetch', 'calendarId', 'alarmsAsked'] satisfies SettingKey[];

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

export class DataService {
  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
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
}
