import { setupSummary, type SetupInput } from './setup-summary';

const NOW = '2026-12-09T12:00:00.000Z';

const input = (over: Partial<SetupInput>): SetupInput => ({
  onDevice: true,
  reading: true,
  notificationAccess: 'granted',
  apps: ['gpay', 'phonepe'],
  answers: {},
  seen: {},
  sms: 'granted',
  smsEnabled: true,
  overlay: 'granted',
  gmail: true,
  now: NOW,
  ...over,
});

type Shown = [label: string, pill: string, fix: string | null];
const shown = (over: Partial<SetupInput>): Shown[] => setupSummary(input(over)).map((r) => [r.label, r.pill.text, r.fix]);

// SPEC.md F1, You're set: what is on and off, with Fix going back to that step.
describe('setupSummary', () => {
  it.each<{ case: string; over: Partial<SetupInput>; expected: Shown[] }>([
    {
      case: 'everything on',
      over: { answers: { gpay: 'on' }, seen: { phonepe: NOW } },
      expected: [
        ['Notification access', 'On', null],
        ['GPay', 'On', null],
        ['PhonePe', 'Working', null],
        ['Bank SMS', 'On', null],
        ['Bank email', 'On', null],
        ['Wallet card', 'On', null],
      ],
    },
    {
      case: 'every step skipped',
      over: { notificationAccess: 'undetermined', sms: 'undetermined', smsEnabled: false, overlay: 'undetermined', gmail: false },
      expected: [
        ['Notification access', 'Off', 'notifications'],
        ['GPay', 'Not checked', 'upi-notifications'],
        ['PhonePe', 'Not checked', 'upi-notifications'],
        ['Bank SMS', 'Not now', 'sms'],
        ['Bank email', 'Not now', 'gmail'],
        ['Wallet card', 'Not now', 'wallet-card'],
      ],
    },
    {
      case: 'an app you said is still off',
      over: { apps: ['gpay'], answers: { gpay: 'off' } },
      expected: [
        ['Notification access', 'On', null],
        ['GPay', 'Off', 'upi-notifications'],
        ['Bank SMS', 'On', null],
        ['Bank email', 'On', null],
        ['Wallet card', 'On', null],
      ],
    },
    {
      case: 'SMS allowed but Read bank SMS turned off',
      over: { apps: [], smsEnabled: false },
      expected: [
        ['Notification access', 'On', null],
        ['Bank SMS', 'Not now', 'sms'],
        ['Bank email', 'On', null],
        ['Wallet card', 'On', null],
      ],
    },
    {
      case: 'SMS denied',
      over: { apps: [], sms: 'denied', smsEnabled: false },
      expected: [
        ['Notification access', 'On', null],
        ['Bank SMS', 'Not now', 'sms'],
        ['Bank email', 'On', null],
        ['Wallet card', 'On', null],
      ],
    },
    {
      case: 'no UPI apps picked gives no app rows',
      over: { apps: [] },
      expected: [
        ['Notification access', 'On', null],
        ['Bank SMS', 'On', null],
        ['Bank email', 'On', null],
        ['Wallet card', 'On', null],
      ],
    },
    {
      case: 'off Android every row says so, with no Fix',
      over: { onDevice: false, notificationAccess: 'unavailable', apps: ['gpay'], sms: 'unavailable', smsEnabled: false, overlay: 'unavailable' },
      expected: [
        ['Notification access', 'Android app only', null],
        ['GPay', 'Android app only', null],
        ['Bank SMS', 'Android app only', null],
        ['Bank email', 'Android app only', null],
        ['Wallet card', 'Android app only', null],
      ],
    },
    {
      case: 'Connect Gmail skipped: Not now, Fix goes back to it (.scratch/bank-email/spec.md, onboarding)',
      over: { apps: [], gmail: false },
      expected: [
        ['Notification access', 'On', null],
        ['Bank SMS', 'On', null],
        ['Bank email', 'Not now', 'gmail'],
        ['Wallet card', 'On', null],
      ],
    },
    // SPEC.md D25: with notification reading off, no Notification access row and no app rows.
    {
      case: 'notification reading off, everything else on',
      over: { reading: false, answers: { gpay: 'off' } },
      expected: [
        ['Bank SMS', 'On', null],
        ['Bank email', 'On', null],
        ['Wallet card', 'On', null],
      ],
    },
    {
      case: 'notification reading off, every step skipped',
      over: { reading: false, notificationAccess: 'unavailable', sms: 'undetermined', smsEnabled: false, overlay: 'undetermined', gmail: false },
      expected: [
        ['Bank SMS', 'Not now', 'sms'],
        ['Bank email', 'Not now', 'gmail'],
        ['Wallet card', 'Not now', 'wallet-card'],
      ],
    },
  ])('$case', ({ over, expected }) => {
    expect(shown(over)).toEqual(expected);
  });

  it('gives each row a unique id and marks app rows with their app', () => {
    const rows = setupSummary(input({}));
    expect(rows.map((r) => r.id)).toEqual(['notifications', 'app:gpay', 'app:phonepe', 'sms', 'email', 'card']);
    expect(rows.map((r) => r.app ?? null)).toEqual([null, 'gpay', 'phonepe', null, null, null]);
  });

  // design `onb-9`: app rows show the app's letter mark, as UPI apps does.
  it.each<{ case: string; app: 'gpay' | 'phonepe' | 'paytm' | 'cred' | 'bhim'; short: string }>([
    { case: 'GPay is G', app: 'gpay', short: 'G' },
    { case: 'PhonePe is Pe, not its first letter', app: 'phonepe', short: 'Pe' },
    { case: 'Paytm is P', app: 'paytm', short: 'P' },
    { case: 'CRED is C', app: 'cred', short: 'C' },
    { case: 'BHIM is B', app: 'bhim', short: 'B' },
  ])('app row short label: $case', ({ app, short }) => {
    const row = setupSummary(input({ apps: [app] })).find((r) => r.kind === 'app');
    expect(row?.short).toBe(short);
  });
});
