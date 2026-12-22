// SPEC.md F1, You're set (design `onb-9`): one row per payment source and per picked UPI app,
// with a status tag and, when something is off, the step that Fix goes back to.
import type { PermissionState } from '@/types/device';
import type { UpiAppId, UpiNotifAnswer } from '@/types/settings';

import { ANDROID_ONLY, appRows, type StatusPill } from './detection-view';
import type { OnboardingStep } from './onboarding-steps';
import { UPI_APP_SHORT } from './upi-app-choice';

export type SetupRow = {
  id: string;
  kind: 'notifications' | 'app' | 'sms' | 'email' | 'card';
  /** Set on app rows, for the logo. */
  app?: UpiAppId;
  /** Set on app rows: the logo's letter mark ("Pe" for PhonePe). */
  short?: string;
  label: string;
  pill: StatusPill;
  /** The step Fix goes back to. Null when the row is on or cannot be fixed here. */
  fix: OnboardingStep | null;
};

export type SetupInput = {
  onDevice: boolean;
  /** bapp reads UPI app notifications. Off leaves out the Notification access and app rows (SPEC.md D25). */
  reading: boolean;
  notificationAccess: PermissionState;
  /** The apps picked in step 3, in order. */
  apps: readonly UpiAppId[];
  answers: Partial<Record<UpiAppId, UpiNotifAnswer>>;
  seen: Partial<Record<UpiAppId, string>>;
  sms: PermissionState;
  smsEnabled: boolean;
  overlay: PermissionState;
  /** A Gmail mailbox is connected (.scratch/bank-email/spec.md, onboarding). */
  gmail: boolean;
  now: string;
};

const ON: StatusPill = { text: 'On', tone: 'success' };
const UNAVAILABLE: StatusPill = { text: ANDROID_ONLY, tone: 'muted' };

function sourceRow(kind: 'notifications' | 'sms' | 'email' | 'card', label: string, onDevice: boolean, on: boolean, offText: string, fix: OnboardingStep): SetupRow {
  if (!onDevice) return { id: kind, kind, label, pill: UNAVAILABLE, fix: null };
  return on ? { id: kind, kind, label, pill: ON, fix: null } : { id: kind, kind, label, pill: { text: offText, tone: 'muted' }, fix };
}

export function setupSummary(input: SetupInput): SetupRow[] {
  const { onDevice } = input;
  const apps = appRows(input.reading ? input.apps : [], input.answers, input.seen, input.now, onDevice).map(
    (row): SetupRow => ({
      id: `app:${row.id}`,
      kind: 'app',
      app: row.id,
      short: UPI_APP_SHORT[row.id],
      label: row.name,
      pill: row.pill,
      fix: row.state === 'unchecked' || row.state === 'off' ? 'upi-notifications' : null,
    }),
  );
  return [
    ...(input.reading ? [sourceRow('notifications', 'Notification access', onDevice, input.notificationAccess === 'granted', 'Off', 'notifications')] : []),
    ...apps,
    sourceRow('sms', 'Bank SMS', onDevice, input.sms === 'granted' && input.smsEnabled, 'Not now', 'sms'),
    sourceRow('email', 'Bank email', onDevice, input.gmail, 'Not now', 'gmail'),
    sourceRow('card', 'Wallet card', onDevice, input.overlay === 'granted', 'Not now', 'wallet-card'),
  ];
}
