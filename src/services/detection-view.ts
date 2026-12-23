// Settings > Payment detection (SPEC.md section 8) and onboarding step 6: what each payment source
// and UPI app row shows, and when to warn that Android may have paused the notification reader
// (.scratch/payment-signals/spec.md, "Settings and permissions").
import type { PermissionState } from '@/types/device';
import type { UpiAppId, UpiNotifAnswer } from '@/types/settings';
import type { NotificationListenerStatus } from '@/types/signals';

import { UPI_APP_NAMES } from './payment-service';
import { UPI_APP_SHORT } from './upi-app-choice';

/** No payment notification and no listener connect for this long: warn that Android may have paused bapp. */
export const QUIET_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const ANDROID_ONLY = 'Android app only';

/** A small status tag. `tone` picks the tint. */
export type StatusPill = { text: string; tone: 'success' | 'warning' | 'muted' };

/** "just now", "12 min ago", "2 h ago", "3 days ago". A future or unreadable time reads as "just now". */
export function timeAgo(iso: string, nowIso: string): string {
  const ms = Date.parse(nowIso) - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < MINUTE) return 'just now';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min ago`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} h ago`;
  const days = Math.floor(ms / DAY);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

/**
 * One UPI app's notifications. bapp cannot read another app's notification settings, so it keeps
 * your answer until it sees a payment from that app: then it is `working`, whatever you said.
 */
export type AppNotifState = 'working' | 'on' | 'unchecked' | 'off';

export function appNotifState(answer: UpiNotifAnswer | undefined, seenAt: string | undefined): AppNotifState {
  if (seenAt) return 'working';
  if (answer === 'on') return 'on';
  if (answer === 'off') return 'off';
  return 'unchecked';
}

const APP_PILLS: Record<AppNotifState, StatusPill> = {
  working: { text: 'Working', tone: 'success' },
  on: { text: 'On', tone: 'success' },
  unchecked: { text: 'Not checked', tone: 'muted' },
  off: { text: 'Off', tone: 'warning' },
};

export type AppRowView = {
  id: UpiAppId;
  name: string;
  /** Letter mark for the logo fallback. */
  short: string;
  state: AppNotifState | 'unavailable';
  pill: StatusPill;
  /** The line under the name on Settings > Payment detection. */
  line: string;
  lineTone: 'muted' | 'warning';
  /** The button label, or null for no button. It opens that app's Android notification page. */
  action: 'Open settings' | 'Open' | null;
};

/** One row per picked UPI app, in the picked order. */
export function appRows(
  apps: readonly UpiAppId[],
  answers: Partial<Record<UpiAppId, UpiNotifAnswer>>,
  seen: Partial<Record<UpiAppId, string>>,
  now: string,
  onDevice: boolean,
): AppRowView[] {
  return apps.map((id) => {
    const name = UPI_APP_NAMES[id];
    const short = UPI_APP_SHORT[id];
    if (!onDevice) return { id, name, short, state: 'unavailable', pill: { text: ANDROID_ONLY, tone: 'muted' }, line: ANDROID_ONLY, lineTone: 'muted', action: null };
    const state = appNotifState(answers[id], seen[id]);
    const pill = APP_PILLS[state];
    switch (state) {
      case 'working':
        return { id, name, short, state, pill, line: `Seen a payment ${timeAgo(seen[id]!, now)}`, lineTone: 'muted', action: null };
      case 'on':
        return { id, name, short, state, pill, line: 'Notifications on. No payment seen yet', lineTone: 'muted', action: 'Open' };
      case 'off':
        return { id, name, short, state, pill, line: 'Notifications off', lineTone: 'warning', action: 'Open settings' };
      case 'unchecked':
        return { id, name, short, state, pill, line: 'Not checked', lineTone: 'muted', action: 'Open settings' };
    }
  });
}

export type DetectionWarning = { kind: 'quiet' | 'disconnected'; text: string };

/**
 * Warn when notification access is on but the reader looks stopped: Android has not connected it,
 * or neither a payment nor a connect happened in the last 3 days (exactly 3 days warns).
 * Nothing to measure from (no payment, no connect) gives no warning.
 */
export function detectionWarning(onDevice: boolean, access: PermissionState, status: NotificationListenerStatus, now: string): DetectionWarning | null {
  if (!onDevice || access !== 'granted') return null;
  if (!status.connected) {
    return { kind: 'disconnected', text: "bapp's notification reader isn't running. Android may have paused bapp to save battery." };
  }
  const times = [status.lastPaymentAt, status.connectedAt].filter((t): t is string => t !== null).map(Date.parse).filter(Number.isFinite);
  if (times.length === 0) return null;
  if (Date.parse(now) - Math.max(...times) < QUIET_AFTER_MS) return null;
  return { kind: 'quiet', text: 'No payment notification in 3 days. Android may have paused bapp to save battery.' };
}

/** A source row: the line under its name, a status tag (none off Android), and what a tap does. */
export type SourceView<A extends string> = { line: string; pill: StatusPill | null; action: A | null };

export type DetectionInput = {
  onDevice: boolean;
  /** bapp reads UPI app notifications. Off leaves out their row and the app rows (SPEC.md D25). */
  reading: boolean;
  access: PermissionState;
  status: NotificationListenerStatus;
  overlay: PermissionState;
  apps: readonly UpiAppId[];
  answers: Partial<Record<UpiAppId, UpiNotifAnswer>>;
  now: string;
};

export type DetectionView = {
  /** Null while bapp does not read notifications: the screen then hides every notification section. */
  notifications: SourceView<'open-access'> | null;
  card: SourceView<'open-overlay'>;
  apps: AppRowView[];
  warning: DetectionWarning | null;
};

const ON: StatusPill = { text: 'On', tone: 'success' };
const OFF: StatusPill = { text: 'Off', tone: 'muted' };

/** Settings > Payment detection. Bank SMS comes from the existing Read bank SMS row view. */
export function detectionView({ onDevice, reading, access, status, overlay, apps, answers, now }: DetectionInput): DetectionView {
  const notifications: DetectionView['notifications'] = !reading
    ? null
    : !onDevice || access === 'unavailable'
      ? { line: ANDROID_ONLY, pill: null, action: null }
      : access === 'granted'
        ? { line: status.lastPaymentAt ? `Last payment seen ${timeAgo(status.lastPaymentAt, now)}` : 'No payment seen yet', pill: ON, action: null }
        : { line: 'Tap to turn on Notification access', pill: OFF, action: 'open-access' };
  const card: DetectionView['card'] =
    !onDevice || overlay === 'unavailable'
      ? { line: ANDROID_ONLY, pill: null, action: null }
      : overlay === 'granted'
        ? { line: 'Display over other apps', pill: ON, action: null }
        : { line: 'Tap to allow display over other apps', pill: OFF, action: 'open-overlay' };
  return {
    notifications,
    card,
    apps: appRows(reading ? apps : [], answers, status.lastPaymentByApp, now, onDevice),
    warning: detectionWarning(onDevice, access, status, now),
  };
}

/**
 * Payment detection needs the Android custom build: the settings openers are there, or the
 * notification listener reports an access state. Web, iOS and Expo Go have neither.
 */
export function canDetectOnDevice(settingsAvailable: boolean, notificationAccess: PermissionState): boolean {
  return settingsAvailable || notificationAccess !== 'unavailable';
}
