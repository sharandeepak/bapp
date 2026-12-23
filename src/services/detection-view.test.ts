import type { PermissionState } from '@/types/device';
import type { UpiAppId, UpiNotifAnswer } from '@/types/settings';
import { NO_LISTENER_STATUS, type NotificationListenerStatus } from '@/types/signals';

import { appNotifState, appRows, canDetectOnDevice, detectionView, detectionWarning, QUIET_AFTER_MS, timeAgo, type AppNotifState, type DetectionInput } from './detection-view';

const NOW = '2026-12-09T12:00:00.000Z';
const ago = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const listener = (over: Partial<NotificationListenerStatus>): NotificationListenerStatus => ({ ...NO_LISTENER_STATUS, ...over });

// Settings > Payment detection: "Last payment seen 12 min ago".
describe('timeAgo', () => {
  it.each<{ case: string; at: string; expected: string }>([
    { case: 'same moment', at: NOW, expected: 'just now' },
    { case: 'under a minute', at: ago(59_000), expected: 'just now' },
    { case: 'exactly one minute', at: ago(MIN), expected: '1 min ago' },
    { case: 'twelve minutes', at: ago(12 * MIN), expected: '12 min ago' },
    { case: 'one minute short of an hour', at: ago(59 * MIN), expected: '59 min ago' },
    { case: 'exactly one hour', at: ago(HOUR), expected: '1 h ago' },
    { case: 'two and a half hours rounds down', at: ago(2.5 * HOUR), expected: '2 h ago' },
    { case: 'just under a day', at: ago(DAY - 1), expected: '23 h ago' },
    { case: 'exactly one day', at: ago(DAY), expected: '1 day ago' },
    { case: 'three days', at: ago(3 * DAY), expected: '3 days ago' },
    { case: 'a time in the future reads as just now', at: ago(-5 * MIN), expected: 'just now' },
    { case: 'an unreadable time reads as just now', at: 'not a time', expected: 'just now' },
  ])('$case', ({ at, expected }) => {
    expect(timeAgo(at, NOW)).toBe(expected);
  });
});

// Onboarding step 6 and Settings > Payment detection: bapp marks an app Working once it sees a payment; until then it keeps your answer.
describe('appNotifState', () => {
  it.each<{ case: string; answer: UpiNotifAnswer | undefined; seenAt: string | undefined; expected: AppNotifState }>([
    { case: 'never asked, never seen', answer: undefined, seenAt: undefined, expected: 'unchecked' },
    { case: 'you said on', answer: 'on', seenAt: undefined, expected: 'on' },
    { case: 'you said not yet', answer: 'off', seenAt: undefined, expected: 'off' },
    { case: 'a payment seen beats no answer', answer: undefined, seenAt: ago(MIN), expected: 'working' },
    { case: 'a payment seen beats "not yet"', answer: 'off', seenAt: ago(MIN), expected: 'working' },
    { case: 'a payment seen with "on"', answer: 'on', seenAt: ago(MIN), expected: 'working' },
  ])('$case', ({ answer, seenAt, expected }) => {
    expect(appNotifState(answer, seenAt)).toBe(expected);
  });
});

// Settings > Payment detection: no payment notification in 3 days means Android may have paused bapp.
describe('detectionWarning', () => {
  it.each<{ case: string; onDevice: boolean; access: PermissionState; status: NotificationListenerStatus; expected: 'quiet' | 'disconnected' | null }>([
    { case: 'off Android', onDevice: false, access: 'unavailable', status: listener({}), expected: null },
    { case: 'access off', onDevice: true, access: 'undetermined', status: listener({ connected: false }), expected: null },
    { case: 'access granted, listener not connected', onDevice: true, access: 'granted', status: listener({ connected: false, connectedAt: ago(HOUR), lastPaymentAt: ago(HOUR) }), expected: 'disconnected' },
    { case: 'payment seen just under 3 days ago', onDevice: true, access: 'granted', status: listener({ connected: true, connectedAt: ago(10 * DAY), lastPaymentAt: ago(QUIET_AFTER_MS - 1) }), expected: null },
    { case: 'payment seen exactly 3 days ago', onDevice: true, access: 'granted', status: listener({ connected: true, connectedAt: ago(10 * DAY), lastPaymentAt: ago(QUIET_AFTER_MS) }), expected: 'quiet' },
    { case: 'payment seen 5 days ago', onDevice: true, access: 'granted', status: listener({ connected: true, connectedAt: ago(10 * DAY), lastPaymentAt: ago(5 * DAY) }), expected: 'quiet' },
    { case: 'old payment but the listener connected recently', onDevice: true, access: 'granted', status: listener({ connected: true, connectedAt: ago(HOUR), lastPaymentAt: ago(5 * DAY) }), expected: null },
    { case: 'never seen a payment, connected 1 hour ago', onDevice: true, access: 'granted', status: listener({ connected: true, connectedAt: ago(HOUR) }), expected: null },
    { case: 'never seen a payment, connected 4 days ago', onDevice: true, access: 'granted', status: listener({ connected: true, connectedAt: ago(4 * DAY) }), expected: 'quiet' },
    { case: 'connected with no times yet', onDevice: true, access: 'granted', status: listener({ connected: true }), expected: null },
  ])('$case', ({ onDevice, access, status, expected }) => {
    expect(detectionWarning(onDevice, access, status, NOW)?.kind ?? null).toBe(expected);
  });

  it('says why and what to do', () => {
    expect(detectionWarning(true, 'granted', listener({ connected: true, lastPaymentAt: ago(4 * DAY) }), NOW)?.text).toBe(
      'No payment notification in 3 days. Android may have paused bapp to save battery.',
    );
  });
});

// Onboarding step 6 and Settings > Payment detection: one row per picked UPI app.
describe('appRows', () => {
  it.each<{
    case: string;
    onDevice: boolean;
    answers: Partial<Record<UpiAppId, UpiNotifAnswer>>;
    seen: Partial<Record<UpiAppId, string>>;
    expected: { pill: string; line: string; action: string | null };
  }>([
    { case: 'not checked', onDevice: true, answers: {}, seen: {}, expected: { pill: 'Not checked', line: 'Not checked', action: 'Open settings' } },
    { case: 'you said on', onDevice: true, answers: { gpay: 'on' }, seen: {}, expected: { pill: 'On', line: 'Notifications on. No payment seen yet', action: 'Open' } },
    { case: 'you said not yet', onDevice: true, answers: { gpay: 'off' }, seen: {}, expected: { pill: 'Off', line: 'Notifications off', action: 'Open settings' } },
    { case: 'payment seen', onDevice: true, answers: {}, seen: { gpay: ago(12 * MIN) }, expected: { pill: 'Working', line: 'Seen a payment 12 min ago', action: null } },
    { case: 'off Android', onDevice: false, answers: { gpay: 'on' }, seen: {}, expected: { pill: 'Android app only', line: 'Android app only', action: null } },
  ])('$case', ({ onDevice, answers, seen, expected }) => {
    const [row] = appRows(['gpay'], answers, seen, NOW, onDevice);
    expect({ pill: row.pill.text, line: row.line, action: row.action }).toEqual(expected);
  });

  it('keeps the picked order and names each app', () => {
    expect(appRows(['phonepe', 'gpay'], {}, {}, NOW, true).map((r) => [r.id, r.name])).toEqual([
      ['phonepe', 'PhonePe'],
      ['gpay', 'GPay'],
    ]);
  });

  it('no apps picked gives no rows', () => {
    expect(appRows([], {}, {}, NOW, true)).toEqual([]);
  });
});

const input = (over: Partial<DetectionInput>): DetectionInput => ({
  onDevice: true,
  reading: true,
  access: 'granted',
  status: listener({ connected: true, connectedAt: ago(HOUR) }),
  overlay: 'granted',
  apps: ['gpay'],
  answers: {},
  now: NOW,
  ...over,
});

// SPEC.md section 8, Settings > Payment detection: the source rows.
describe('detectionView', () => {
  it.each<{ case: string; over: Partial<DetectionInput>; expected: { notifications: [string, string | null, string | null]; card: [string, string | null, string | null] } }>([
    {
      case: 'everything on, payment seen 12 min ago',
      over: { status: listener({ connected: true, connectedAt: ago(DAY), lastPaymentAt: ago(12 * MIN) }) },
      expected: { notifications: ['Last payment seen 12 min ago', 'On', null], card: ['Display over other apps', 'On', null] },
    },
    {
      case: 'access on, no payment seen yet',
      over: {},
      expected: { notifications: ['No payment seen yet', 'On', null], card: ['Display over other apps', 'On', null] },
    },
    {
      case: 'access and overlay off',
      over: { access: 'undetermined', overlay: 'undetermined' },
      expected: { notifications: ['Tap to turn on Notification access', 'Off', 'open-access'], card: ['Tap to allow display over other apps', 'Off', 'open-overlay'] },
    },
    {
      case: 'off Android',
      over: { onDevice: false, access: 'unavailable', overlay: 'unavailable' },
      expected: { notifications: ['Android app only', null, null], card: ['Android app only', null, null] },
    },
  ])('$case', ({ over, expected }) => {
    const view = detectionView(input(over));
    expect([view.notifications?.line, view.notifications?.pill?.text ?? null, view.notifications?.action]).toEqual(expected.notifications);
    expect([view.card.line, view.card.pill?.text ?? null, view.card.action]).toEqual(expected.card);
  });

  it('carries the warning and the app rows', () => {
    const view = detectionView(input({ status: listener({ connected: false }), apps: ['gpay', 'cred'] }));
    expect(view.warning?.kind).toBe('disconnected');
    expect(view.apps.map((a) => a.id)).toEqual(['gpay', 'cred']);
  });

  // SPEC.md D25: bapp does not read notifications. The wallet card row is unaffected.
  it('leaves out every notification row with notification reading off', () => {
    const view = detectionView(input({ reading: false, access: 'unavailable', apps: ['gpay', 'cred'], answers: { gpay: 'off' } }));
    expect(view).toEqual({ notifications: null, card: { line: 'Display over other apps', pill: { text: 'On', tone: 'success' }, action: null }, apps: [], warning: null });
  });
});

describe('canDetectOnDevice', () => {
  it.each<{ case: string; settingsAvailable: boolean; access: 'granted' | 'denied' | 'undetermined' | 'unavailable'; expected: boolean }>([
    { case: 'web: no settings openers, no notification access', settingsAvailable: false, access: 'unavailable', expected: false },
    { case: 'Android: settings openers present', settingsAvailable: true, access: 'unavailable', expected: true },
    { case: 'Android: notification access not turned on yet', settingsAvailable: false, access: 'undetermined', expected: true },
    { case: 'Android: notification access granted', settingsAvailable: false, access: 'granted', expected: true },
    { case: 'both present', settingsAvailable: true, access: 'granted', expected: true },
  ])('$case', ({ settingsAvailable, access, expected }) => {
    expect(canDetectOnDevice(settingsAvailable, access)).toBe(expected);
  });
});
