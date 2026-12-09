import type { PermissionState } from '@/types/device';
import type { CardAccess } from '@/types/payments';

import { archivedLabel, AUTO_CONFIRM_LABEL, cardRowView, type CardRowView, permissionCardView, type PermissionCardView, smsRowView, type SmsRowView, walletCountLabels } from './settings-view';

// SPEC.md section 8: Read bank SMS "On or off. Shows permission state. Android custom build only."
describe('smsRowView', () => {
  it.each<{ case: string; permission: PermissionState; enabled: boolean; expected: SmsRowView }>([
    { case: 'granted and on', permission: 'granted', enabled: true, expected: { on: true, disabled: false, status: 'Allowed', tone: 'success', needsPermission: false } },
    { case: 'granted but turned off', permission: 'granted', enabled: false, expected: { on: false, disabled: false, status: 'Off', tone: 'muted', needsPermission: false } },
    { case: 'never asked', permission: 'undetermined', enabled: false, expected: { on: false, disabled: false, status: 'Off', tone: 'muted', needsPermission: true } },
    { case: 'setting on but permission later revoked shows off', permission: 'denied', enabled: true, expected: { on: false, disabled: false, status: 'Not allowed. Allow SMS in system settings', tone: 'warning', needsPermission: true } },
    { case: 'denied', permission: 'denied', enabled: false, expected: { on: false, disabled: false, status: 'Not allowed. Allow SMS in system settings', tone: 'warning', needsPermission: true } },
    { case: 'web, iOS or Expo Go', permission: 'unavailable', enabled: false, expected: { on: false, disabled: true, status: 'Android app only', tone: 'muted', needsPermission: false } },
    { case: 'unavailable ignores a stored on', permission: 'unavailable', enabled: true, expected: { on: false, disabled: true, status: 'Android app only', tone: 'muted', needsPermission: false } },
  ])('$case', ({ permission, enabled, expected }) => {
    expect(smsRowView(permission, enabled)).toEqual(expected);
  });
});

// SPEC.md F1 step 4 and section 10: camera and SMS cards, "Not now" allowed.
describe('permissionCardView', () => {
  it.each<{ permission: PermissionState; expected: PermissionCardView }>([
    { permission: 'undetermined', expected: 'ask' },
    { permission: 'granted', expected: 'allowed' },
    { permission: 'denied', expected: 'denied' },
    { permission: 'unavailable', expected: 'unavailable' },
  ])('$permission', ({ permission, expected }) => {
    expect(permissionCardView(permission)).toBe(expected);
  });
});

// design `settings`: Archived row shows "None" when empty.
describe('archivedLabel', () => {
  it.each<{ count: number; expected: string }>([
    { count: 0, expected: 'None' },
    { count: 1, expected: '1' },
    { count: 12, expected: '12' },
  ])('$count', ({ count, expected }) => {
    expect(archivedLabel(count)).toBe(expected);
  });
});

// SPEC.md section 8: Manage wallets count and the Archived row.
describe('walletCountLabels', () => {
  const active = { archivedAt: null };
  const gone = { archivedAt: '2026-11-01T00:00:00.000Z' };
  it.each<{ case: string; wallets: { archivedAt: string | null }[]; expected: { active: string; archived: string } }>([
    { case: 'no wallets', wallets: [], expected: { active: '0', archived: 'None' } },
    { case: 'only active wallets', wallets: [active, active, active], expected: { active: '3', archived: 'None' } },
    { case: 'one archived', wallets: [active, gone, active], expected: { active: '2', archived: '1' } },
    { case: 'every wallet archived', wallets: [gone, gone], expected: { active: '0', archived: '2' } },
  ])('$case', ({ wallets, expected }) => {
    expect(walletCountLabels(wallets)).toEqual(expected);
  });
});

// SPEC.md section 8: Auto-confirm window shows "30 minutes" (design `settings`: "30 min").
describe('AUTO_CONFIRM_LABEL', () => {
  it('reads the 30 minute window as the design writes it', () => {
    expect(AUTO_CONFIRM_LABEL).toBe('30 min');
  });
});

// SPEC.md section 8 and 10: Payment cards row.
describe('cardRowView', () => {
  it.each<{ case: string; access: CardAccess; smsOn: boolean; expected: CardRowView }>([
    { case: 'web, iOS or Expo Go', access: 'unavailable', smsOn: true, expected: { status: 'Android app only', tone: 'muted', actionable: false } },
    { case: 'SMS receive permission missing', access: 'needs-sms', smsOn: true, expected: { status: 'Tap to allow SMS', tone: 'warning', actionable: true } },
    { case: 'overlay permission missing', access: 'needs-overlay', smsOn: true, expected: { status: 'Tap to allow "Display over other apps"', tone: 'warning', actionable: true } },
    { case: 'ready with SMS on', access: 'ready', smsOn: true, expected: { status: 'On', tone: 'success', actionable: false } },
    { case: 'ready but SMS off', access: 'ready', smsOn: false, expected: { status: 'Turn on Read bank SMS first', tone: 'muted', actionable: false } },
  ])('$case', ({ access, smsOn, expected }) => {
    expect(cardRowView(access, smsOn)).toEqual(expected);
  });
});
