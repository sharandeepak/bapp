// SPEC.md section 8, Settings rows, and section 10, permissions. What each row shows.
import type { PermissionState } from '@/types/device';

import { MATCH_AFTER_MS } from './sms-match';

/** Payments > "Auto-confirm after": design `settings` writes SPEC.md's "30 minutes" as "30 min". Read only in the MVP. */
export const AUTO_CONFIRM_LABEL = `${MATCH_AFTER_MS / 60_000} min`;
/** Cycle > Credit day. Read only in the MVP (A7). */
export const CREDIT_DAY_LABEL = '1st of every month';
/** About. The app is a ledger of budget numbers (SPEC.md intro). */
export const HOLDS_NO_MONEY_LABEL = 'This app holds no money.';

export type SmsRowView = {
  /** The toggle position. */
  on: boolean;
  /** No toggle action: the platform cannot read SMS. */
  disabled: boolean;
  status: string;
  tone: 'success' | 'warning' | 'muted';
  /** Turning it on must ask the system first. */
  needsPermission: boolean;
};

/**
 * Payments > Read bank SMS. On only when the setting is on and the system allows it. A denied
 * permission says so, because the switch alone cannot fix it.
 */
export function smsRowView(permission: PermissionState, enabled: boolean): SmsRowView {
  switch (permission) {
    case 'unavailable':
      return { on: false, disabled: true, status: 'Android app only', tone: 'muted', needsPermission: false };
    case 'denied':
      return { on: false, disabled: false, status: 'Not allowed. Allow SMS in system settings', tone: 'warning', needsPermission: true };
    case 'undetermined':
      return { on: false, disabled: false, status: 'Off', tone: 'muted', needsPermission: true };
    case 'granted':
      return enabled
        ? { on: true, disabled: false, status: 'Allowed', tone: 'success', needsPermission: false }
        : { on: false, disabled: false, status: 'Off', tone: 'muted', needsPermission: false };
  }
}

/** Onboarding permission cards: what the card's action area shows. */
export type PermissionCardView = 'ask' | 'allowed' | 'denied' | 'unavailable';

export function permissionCardView(permission: PermissionState): PermissionCardView {
  switch (permission) {
    case 'granted':
      return 'allowed';
    case 'denied':
      return 'denied';
    case 'unavailable':
      return 'unavailable';
    case 'undetermined':
      return 'ask';
  }
}

/** Wallets > Archived: "None", or the count. */
export function archivedLabel(count: number): string {
  return count === 0 ? 'None' : String(count);
}

/** Wallets section counts: active wallets ("Other" included) and the Archived label. */
export function walletCountLabels(wallets: readonly { archivedAt: string | null }[]): { active: string; archived: string } {
  const archived = wallets.filter((w) => w.archivedAt !== null).length;
  return { active: String(wallets.length - archived), archived: archivedLabel(archived) };
}
