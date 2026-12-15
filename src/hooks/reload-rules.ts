// When a query re-reads, kept free of React so the rules run in a case table.
import type { AppStateStatus } from 'react-native';

import type { AppEvent } from '@/services/events';
import type { SettingKey } from '@/types/settings';

/** What makes a query read again. Leave a field out to ignore that source. */
export type ReloadOn = {
  /** Re-read when an app event matches, such as `onLedgerChange`. */
  events?: (event: AppEvent) => boolean;
  /** Re-read when one of these settings is saved. */
  settingKeys?: readonly SettingKey[];
  /** Re-read when the app returns to the foreground, for example back from an Android settings page. */
  foreground?: boolean;
};

/** Something that happened while the query is mounted. */
export type ReloadSignal =
  | { kind: 'event'; event: AppEvent }
  | { kind: 'setting'; key: SettingKey }
  | { kind: 'app-state'; state: AppStateStatus };

export function shouldReload(rules: ReloadOn, signal: ReloadSignal): boolean {
  switch (signal.kind) {
    case 'event':
      return rules.events?.(signal.event) ?? false;
    case 'setting':
      return rules.settingKeys?.includes(signal.key) ?? false;
    case 'app-state':
      return rules.foreground === true && signal.state === 'active';
  }
}

/** Reload on any ledger or wallet write. */
export const onLedgerChange = (event: AppEvent) => event.type === 'entries-changed' || event.type === 'wallets-changed' || event.type === 'payment-confirmed';

/** Reload when the bank SMS waiting in To review change. */
export const onReviewChange = (event: AppEvent) => event.type === 'review-changed';
