// SPEC.md section 8, Settings rows, and section 10, permissions. What each row shows.
import type { PermissionState } from '@/types/device';
import type { CardAccess } from '@/types/payments';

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

export type CardRowView = {
  status: string;
  tone: 'success' | 'warning' | 'muted';
  /** Tapping the row asks the system for what is missing. */
  actionable: boolean;
};

/**
 * Payments > Payment cards (SPEC.md section 8 and 10): whether the outside-payment card can show.
 * It also needs "Read bank SMS" on, because the card reads the same bank SMS.
 */
export function cardRowView(access: CardAccess, smsOn: boolean): CardRowView {
  switch (access) {
    case 'unavailable':
      return { status: 'Android app only', tone: 'muted', actionable: false };
    case 'needs-sms':
      return { status: 'Tap to allow SMS', tone: 'warning', actionable: true };
    case 'needs-overlay':
      return { status: 'Tap to allow "Display over other apps"', tone: 'warning', actionable: true };
    case 'ready':
      return smsOn ? { status: 'On', tone: 'success', actionable: false } : { status: 'Turn on Read bank SMS first', tone: 'muted', actionable: false };
  }
}
