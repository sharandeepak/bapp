import type { MemoryDeviceSettingsRepository } from '@/repositories/device-settings/memory';
import type { MemoryHapticsRepository } from '@/repositories/haptics/memory';
import type { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { MailMessageGoneError, MailRateLimitError } from '@/repositories/mail';
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { MemoryWalletCardRepository } from '@/repositories/wallet-card/memory';
import { memoryRepositories } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { UnreadableEmails, UnreadableSample, UnsupportedBanks } from '@/types/mail';
import type { CardAccess } from '@/types/payments';
import type { NotificationSample } from '@/types/signals';
import type { UpiAppId, UpiNotifAnswer } from '@/types/settings';

import { fixedClock } from './clock';
import { AppEvents } from './events';
import { HapticsService } from './haptics-service';
import { sequentialIds } from './ids';
import { PaymentDetectionService, SampleUnavailableError } from './payment-detection-service';
import { SettingsService } from './settings-service';

const NOW = '2026-12-09T12:00:00.000Z';

type Setup = { access?: PermissionState; overlay?: PermissionState; sms?: PermissionState; card?: CardAccess };

function setup({ access = 'unavailable', overlay = 'unavailable', sms = 'unavailable', card = 'unavailable' }: Setup = {}) {
  const repos = { ...memoryRepositories(), smsInbox: new MemorySmsInboxRepository(sms), walletCard: new MemoryWalletCardRepository(card) };
  const clock = fixedClock(NOW);
  const settings = new SettingsService(repos.settings, clock);
  const haptics = new HapticsService(repos.haptics, settings);
  const notifications = repos.paymentNotifications as MemoryPaymentNotificationsRepository;
  const device = repos.deviceSettings as MemoryDeviceSettingsRepository;
  notifications.state = access;
  device.overlay = overlay;
  const service = new PaymentDetectionService(repos, { clock, ids: sequentialIds(), settings, haptics, events: new AppEvents() });
  return { service, settings, notifications, device, repos, fired: (repos.haptics as MemoryHapticsRepository).fired };
}

// SPEC.md F1: steps 5 to 8 only on Android.
describe('PaymentDetectionService.onDevice', () => {
  it.each<{ case: string; access: PermissionState; overlay: PermissionState; expected: boolean }>([
    { case: 'web', access: 'unavailable', overlay: 'unavailable', expected: false },
    { case: 'Android with the settings openers', access: 'unavailable', overlay: 'undetermined', expected: true },
    { case: 'Android with the notification listener only', access: 'undetermined', overlay: 'unavailable', expected: true },
  ])('$case', async ({ access, overlay, expected }) => {
    await expect(setup({ access, overlay }).service.onDevice()).resolves.toBe(expected);
  });
});

// SPEC.md F1 step 5: on return from Notification access, a granted access turns `notificationsEnabled` on.
describe('PaymentDetectionService.syncNotificationAccess', () => {
  it.each<{ case: string; access: PermissionState; expectedEnabled: boolean }>([
    { case: 'granted turns it on', access: 'granted', expectedEnabled: true },
    { case: 'still off leaves it off', access: 'undetermined', expectedEnabled: false },
    { case: 'web leaves it off', access: 'unavailable', expectedEnabled: false },
  ])('$case', async ({ access, expectedEnabled }) => {
    const { service, settings } = setup({ access });
    await expect(service.syncNotificationAccess()).resolves.toBe(access);
    await expect(settings.get('notificationsEnabled')).resolves.toBe(expectedEnabled);
  });
});

// SPEC.md F1 step 6: "Are <app> notifications on now?" saves at once. Yes: success haptic. Not yet: warning haptic.
describe('PaymentDetectionService.answerApp', () => {
  it.each<{ case: string; before: Partial<Record<UpiAppId, UpiNotifAnswer>>; app: UpiAppId; answer: UpiNotifAnswer; expected: Partial<Record<UpiAppId, UpiNotifAnswer>>; haptic: string }>([
    { case: 'first answer yes', before: {}, app: 'gpay', answer: 'on', expected: { gpay: 'on' }, haptic: 'notify:success' },
    { case: 'first answer not yet', before: {}, app: 'gpay', answer: 'off', expected: { gpay: 'off' }, haptic: 'notify:warning' },
    { case: 'keeps other apps', before: { phonepe: 'off' }, app: 'gpay', answer: 'on', expected: { phonepe: 'off', gpay: 'on' }, haptic: 'notify:success' },
    { case: 'replaces an earlier answer', before: { gpay: 'off' }, app: 'gpay', answer: 'on', expected: { gpay: 'on' }, haptic: 'notify:success' },
  ])('$case', async ({ before, app, answer, expected, haptic }) => {
    const { service, settings, fired } = setup();
    await settings.set('upiNotifAnswers', before);
    await service.answerApp(app, answer);
    await expect(settings.get('upiNotifAnswers')).resolves.toEqual(expected);
    expect(fired).toEqual([haptic]);
  });
});

describe('PaymentDetectionService openers', () => {
  it('opens each Android page through the device settings repository', async () => {
    const { service, device, notifications } = setup({ overlay: 'undetermined' });
    await service.openAppNotificationSettings('phonepe');
    await service.openAppInfo();
    await service.openBatterySettings();
    await service.openOverlaySettings();
    await service.openNotificationAccess();
    expect(device.opened).toEqual(['app-notifications:phonepe', 'app-info', 'battery', 'overlay']);
    expect(notifications.opened).toBe(1);
  });
});

// SPEC.md section 8, Settings > Payment detection: reads the saved apps and answers.
describe('PaymentDetectionService.detection', () => {
  it('uses the saved UPI apps and answers', async () => {
    const { service, settings } = setup({ access: 'granted', overlay: 'granted' });
    await settings.set('upiApps', ['cred', 'gpay']);
    await settings.set('upiNotifAnswers', { gpay: 'off' });
    const view = await service.detection();
    expect(view.apps.map((a) => [a.id, a.pill.text])).toEqual([
      ['cred', 'Not checked'],
      ['gpay', 'Off'],
    ]);
    expect(view.notifications.pill?.text).toBe('On');
  });
});

// SPEC.md F1, You're set: uses the apps picked in step 3, which are not saved until Go to Home.
describe('PaymentDetectionService.setupSummary', () => {
  it.each<{ case: string; sms: PermissionState; smsEnabled: boolean; expected: string }>([
    { case: 'SMS allowed and on', sms: 'granted', smsEnabled: true, expected: 'On' },
    { case: 'SMS not allowed', sms: 'undetermined', smsEnabled: false, expected: 'Not now' },
  ])('$case', async ({ sms, smsEnabled, expected }) => {
    const { service, settings } = setup({ access: 'granted', overlay: 'granted' });
    await settings.set('smsEnabled', smsEnabled);
    const rows = await service.setupSummary(['bhim'], sms);
    expect(rows.map((r) => r.label)).toEqual(['Notification access', 'BHIM', 'Bank SMS', 'Bank email', 'Wallet card']);
    expect(rows.find((r) => r.id === 'sms')?.pill.text).toBe(expected);
  });

  // .scratch/bank-email/spec.md, onboarding: Connect Gmail is a step, so You're set shows it.
  it.each<{ case: string; state: 'connected' | 'needs-reconnect' | 'removed' | null; expected: string }>([
    { case: 'no Gmail connected: Not now', state: null, expected: 'Not now' },
    { case: 'Gmail connected: On', state: 'connected', expected: 'On' },
    { case: 'Gmail disconnected: Not now', state: 'needs-reconnect', expected: 'Not now' },
    { case: 'Gmail removed: Not now', state: 'removed', expected: 'Not now' },
  ])('$case', async ({ state, expected }) => {
    const { service, repos } = setup({ access: 'granted', overlay: 'granted' });
    if (state) repos.mail = new MemoryMailRepository([{ id: 'mb1', address: 'me@gmail.com', state, connectedAt: NOW }]);
    const rows = await service.setupSummary([], 'granted');
    expect(rows.find((r) => r.id === 'email')?.pill.text).toBe(expected);
  });
});

// SPEC.md section 10: READ_SMS permission, and the "Read bank SMS" setting it turns on.
describe('PaymentDetectionService.requestSmsPermission', () => {
  it.each<{ case: string; sms: PermissionState; smsEnabled: boolean }>([
    { case: 'granted turns SMS reading on', sms: 'granted', smsEnabled: true },
    { case: 'denied leaves it off', sms: 'denied', smsEnabled: false },
    { case: 'unavailable leaves it off', sms: 'unavailable', smsEnabled: false },
  ])('$case', async ({ sms, smsEnabled }) => {
    const { service, settings } = setup({ sms });
    await expect(service.requestSmsPermission()).resolves.toBe(sms);
    await expect(service.smsPermission()).resolves.toBe(sms);
    expect(await settings.get('smsEnabled')).toBe(smsEnabled);
  });
});

// SPEC.md section 10: the Payment cards row.
describe('PaymentDetectionService.cardAccess', () => {
  it.each<{ case: string; card: CardAccess }>([
    { case: 'ready', card: 'ready' },
    { case: 'needs SMS', card: 'needs-sms' },
    { case: 'needs overlay', card: 'needs-overlay' },
    { case: 'unavailable', card: 'unavailable' },
  ])('$case', async ({ card }) => {
    const { service } = setup({ card });
    await expect(service.cardAccess()).resolves.toBe(card);
    await expect(service.requestCardAccess()).resolves.toBe(card);
  });
});

// Story 28: "Save notification samples": the switch tells the listener, off clears them, Share writes a file.
describe('PaymentDetectionService notification samples', () => {
  const sample = (title: string, parsed: boolean): NotificationSample => ({ app: 'gpay', postedAt: NOW, title, body: 'Ref ############', parsed });

  it.each<{ case: string; on: boolean; left: number }>([
    { case: 'on keeps the samples and tells the listener', on: true, left: 2 },
    { case: 'off clears them and tells the listener', on: false, left: 0 },
  ])('$case', async ({ on, left }) => {
    const { service, notifications } = setup();
    notifications.simulate(null, sample('₹### paid to Swiggy', true));
    notifications.simulate(null, sample('₹### received from Ravi', false));
    await service.setNotificationSamples(on);
    await expect(service.notificationSamples()).resolves.toHaveLength(left);
    expect(notifications.config?.samples).toBe(on);
  });

  it('a change to a listener setting sends the config again', async () => {
    const { settings, notifications } = setup();
    await settings.set('upiApps', ['paytm']);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(notifications.config?.apps).toEqual(['paytm']);
  });

  it.each<{ case: string; samples: NotificationSample[]; expected: { count: number; shared: boolean; fileName: string | null }; text: string | null }>([
    { case: 'no samples: nothing to share', samples: [], expected: { count: 0, shared: false, fileName: null }, text: null },
    {
      case: 'samples are written newest first with the app and whether each read as a payment',
      samples: [sample('₹### received from Ravi', false), sample('₹### paid to Swiggy', true)],
      expected: { count: 2, shared: true, fileName: 'bapp-notification-samples-2026-12-09.txt' },
      text: `${NOW} GPay (read as a payment)\n₹### paid to Swiggy\nRef ############\n\n${NOW} GPay (skipped)\n₹### received from Ravi\nRef ############\n`,
    },
  ])('share: $case', async ({ samples, expected, text }) => {
    const { service, notifications, repos } = setup();
    for (const s of samples) notifications.simulate(null, s);
    await expect(service.shareNotificationSamples()).resolves.toEqual(expected);
    expect(expected.fileName ? repos.files.written.get(expected.fileName) : null).toBe(text);
  });
});

// SPEC.md section 8, Payment detection screen, and stories 58 and 59: "3 bank emails couldn't be
// read" with Share sample, which shares the masked sample only when you tap it.
describe('PaymentDetectionService unreadable bank emails', () => {
  const masked: UnreadableSample = { from: 'alerts@hdfcbank.bank.in', subject: 'UPI txn', body: 'Account #### was debited.' };
  const store = (count: number): UnreadableEmails => ({ hdfc: { count, seen: ['mb1/m1'], sample: masked } });

  it.each<{ case: string; store: UnreadableEmails | null; expected: { count: number; line: string } | null }>([
    { case: 'never fetched: no row', store: null, expected: null },
    { case: 'none unreadable: no row', store: {}, expected: null },
    { case: 'three unreadable', store: store(3), expected: { count: 3, line: "3 bank emails couldn't be read" } },
  ])('view: $case', async ({ store: s, expected }) => {
    const { service, settings } = setup();
    if (s) await settings.set('unreadableEmails', s);
    await expect(service.unreadableEmails()).resolves.toEqual(expected);
  });

  it.each<{ case: string; store: UnreadableEmails; canShare: boolean; expected: { count: number; shared: boolean; fileName: string | null }; text: string | null }>([
    { case: 'nothing to share: no file, no share sheet', store: {}, canShare: true, expected: { count: 0, shared: false, fileName: null }, text: null },
    {
      case: 'shares the masked sample as a file',
      store: store(3),
      canShare: true,
      expected: { count: 3, shared: true, fileName: 'bapp-bank-email-sample-2026-12-09.txt' },
      text: "HDFC Bank: 3 couldn't be read\nFrom: alerts@hdfcbank.bank.in\nSubject: UPI txn\n\nAccount #### was debited.\n",
    },
    {
      case: 'no share sheet (web): the file is only written',
      store: store(1),
      canShare: false,
      expected: { count: 1, shared: false, fileName: 'bapp-bank-email-sample-2026-12-09.txt' },
      text: "HDFC Bank: 1 couldn't be read\nFrom: alerts@hdfcbank.bank.in\nSubject: UPI txn\n\nAccount #### was debited.\n",
    },
  ])('share: $case', async ({ store: s, canShare, expected, text }) => {
    const { service, settings, repos } = setup();
    repos.sharer.isAvailable = async () => canShare;
    await settings.set('unreadableEmails', s);
    await expect(service.shareUnreadableSample()).resolves.toEqual(expected);
    expect(expected.fileName ? repos.files.written.get(expected.fileName) : null).toBe(text);
    expect(repos.sharer.shared).toEqual(expected.shared ? [{ uri: `memory://files/${expected.fileName}`, mimeType: 'text/plain' }] : []);
  });

  it('nothing is written or shared until Share is tapped', async () => {
    const { service, settings, repos } = setup();
    await settings.set('unreadableEmails', store(2));
    await service.unreadableEmails();
    expect(repos.files.written.size).toBe(0);
    expect(repos.sharer.shared).toEqual([]);
  });
});

// .scratch/bank-email/spec.md, "Finding banks with unknown senders": "Found alerts from Canara Bank.
// Not supported yet" with Share sample. The alert's body is read only when Share is tapped, and
// shared with every digit masked.
describe('PaymentDetectionService unsupported banks', () => {
  const MB = { id: 'mb1', address: 'me@example.com', state: 'connected' as const, connectedAt: '2026-12-01T00:00:00.000Z' };
  const canara: UnsupportedBanks = {
    canara: { name: 'Canara Bank', count: 2, seen: ['mb1/c1', 'mb1/c2'], latest: { mailboxId: 'mb1', messageId: 'c2', receivedAt: NOW } },
  };
  const message = { id: 'c2', from: 'Canara Bank <alerts@canarabank.bank.in>', subject: 'Debit alert 09-12-26', body: 'A/c XX1234 debited Rs 50.00', receivedAt: NOW, sentAt: NOW };

  function withMail(mailboxes = [MB]) {
    const s = setup();
    const mail = new MemoryMailRepository(mailboxes);
    mail.deliver('mb1', message);
    const service = new PaymentDetectionService({ ...s.repos, mail }, { clock: fixedClock(NOW), ids: sequentialIds(), settings: s.settings, haptics: new HapticsService(s.repos.haptics, s.settings), events: new AppEvents() });
    return { ...s, service, mail };
  }

  it.each<{ case: string; store: UnsupportedBanks | null; expected: unknown }>([
    { case: 'never found: no rows', store: null, expected: [] },
    { case: 'Canara found twice', store: canara, expected: [{ key: 'canara', name: 'Canara Bank', line: 'Found alerts from Canara Bank. Not supported yet', detail: '2 alerts' }] },
  ])('view: $case', async ({ store, expected }) => {
    const { service, settings, mail } = withMail();
    if (store) await settings.set('unsupportedBanks', store);
    await expect(service.unsupportedBanks()).resolves.toEqual(expected);
    expect(mail.calls).toEqual([]);
  });

  it('share: reads the newest alert only now, and shares it with every digit masked', async () => {
    const { service, settings, repos, mail } = withMail();
    await settings.set('unsupportedBanks', canara);
    await expect(service.shareUnsupportedSample('canara')).resolves.toEqual({ count: 2, shared: true, fileName: 'bapp-unsupported-bank-sample-2026-12-09.txt' });
    expect(mail.calls.map((c) => `${c.kind} ${'messageId' in c ? c.messageId : ''}`)).toEqual(['read c2']);
    expect(repos.files.written.get('bapp-unsupported-bank-sample-2026-12-09.txt')).toBe(
      'Canara Bank: 2 alerts, not supported yet\nFrom: alerts@canarabank.bank.in\nSubject: Debit alert ##-##-##\n\nA/c XX#### debited Rs ##.##\n',
    );
    expect(repos.sharer.shared).toEqual([{ uri: 'memory://files/bapp-unsupported-bank-sample-2026-12-09.txt', mimeType: 'text/plain' }]);
  });

  it('share: a bank with nothing found shares nothing and reads nothing', async () => {
    const { service, mail, repos } = withMail();
    await expect(service.shareUnsupportedSample('canara')).resolves.toEqual({ count: 0, shared: false, fileName: null });
    expect(mail.calls).toEqual([]);
    expect(repos.files.written.size).toBe(0);
  });

  it.each<{ case: string; act: (mail: MemoryMailRepository) => Promise<void> | void }>([
    { case: 'its mailbox was removed', act: (mail) => mail.disconnect('mb1') },
    { case: 'its mailbox lost consent', act: (mail) => mail.loseConsent('mb1') },
    {
      case: 'the email was deleted',
      act: (mail) => {
        mail.read = async () => {
          throw new MailMessageGoneError();
        };
      },
    },
  ])('share: $case, so the email cannot be read: a plain reason, nothing is shared', async ({ act }) => {
    const { service, settings, repos, mail } = withMail();
    await settings.set('unsupportedBanks', canara);
    await act(mail);
    const error: unknown = await service.shareUnsupportedSample('canara').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SampleUnavailableError);
    expect((error as Error).message).toBe("That alert can't be read now. Share works again after the next alert from Canara Bank, or after you reconnect Gmail if it was disconnected.");
    expect(repos.sharer.shared).toEqual([]);
  });

  it('share: another failure (a rate limit) is thrown as it is', async () => {
    const { service, settings, mail } = withMail();
    await settings.set('unsupportedBanks', canara);
    mail.rateLimit();
    await expect(service.shareUnsupportedSample('canara')).rejects.toBeInstanceOf(MailRateLimitError);
  });
});
