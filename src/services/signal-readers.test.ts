import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import { NO_ORIGIN, type InboxSms } from '@/types/payments';
import type { Settings } from '@/types/settings';
import type { NotificationSignal, ReadSignal } from '@/types/signals';

import { fixedClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { EmailSignalQueue } from './mail-sync';
import { SettingsService } from './settings-service';
import { signalReaders } from './signal-readers';

const NOW = '2026-12-20T04:32:00.000Z';
const FROM = '2026-12-20T04:30:00.000Z';
const REF = '612345678901';

type Setup = { settings?: Partial<Settings>; sms?: PermissionState; access?: PermissionState; inbox?: InboxSms[]; notifications?: NotificationSignal[] };

async function setup(s: Setup) {
  const smsInbox = new MemorySmsInboxRepository(s.sms ?? 'granted');
  const paymentNotifications = new MemoryPaymentNotificationsRepository(s.access ?? 'granted');
  const repos = { ...memoryRepositories(), smsInbox, paymentNotifications };
  const services = createServices(repos, { clock: fixedClock(NOW), ids: sequentialIds() });
  const settings: Partial<Settings> = { smsEnabled: true, notificationsEnabled: true, ...s.settings };
  for (const [key, value] of Object.entries(settings)) await repos.settings.set(key as keyof Settings, value as never, NOW);
  for (const m of s.inbox ?? []) smsInbox.simulate(m);
  for (const n of s.notifications ?? []) paymentNotifications.simulate(n, null);
  // Settings writes above re-send the listener config; each row checks what `prepare` sends.
  paymentNotifications.config = null;
  const queue = new EmailSignalQueue(services.settings);
  const [sms, notification, email] = signalReaders(repos, services.settings, queue);
  return { sms, notification, email, queue, paymentNotifications, repos };
}

// SPEC.md section 5, when it runs: a source is read when its setting is on and Android allows it.
describe('signalReaders: prepare', () => {
  it.each<{ case: string; setup: Setup; sms: boolean; notification: boolean }>([
    { case: 'both on and permitted', setup: {}, sms: true, notification: true },
    { case: '"Read bank SMS" off', setup: { settings: { smsEnabled: false } }, sms: false, notification: true },
    { case: 'READ_SMS denied', setup: { sms: 'denied' }, sms: false, notification: true },
    { case: 'SMS unavailable (web, Expo Go)', setup: { sms: 'unavailable' }, sms: false, notification: true },
    { case: '"Read payment notifications" off', setup: { settings: { notificationsEnabled: false } }, sms: true, notification: false },
    { case: 'Notification access denied', setup: { access: 'denied' }, sms: true, notification: false },
  ])('$case', async ({ setup: s, sms, notification }) => {
    const readers = await setup(s);
    await expect(readers.sms.prepare()).resolves.toBe(sms);
    await expect(readers.notification.prepare()).resolves.toBe(notification);
  });

  it.each<{ case: string; settings: Partial<Settings> }>([
    { case: 'notifications on', settings: { upiApps: ['gpay'], notificationSamples: true } },
    { case: 'notifications off: the listener is still told', settings: { notificationsEnabled: false, upiApps: ['phonepe'], notificationSamples: false } },
  ])('the notification reader sends the listener its config: $case', async ({ settings }) => {
    const readers = await setup({ settings });
    await readers.notification.prepare();
    expect(readers.paymentNotifications.config).toEqual({
      enabled: settings.notificationsEnabled ?? true,
      apps: settings.upiApps,
      samples: settings.notificationSamples,
    });
  });
});

// SPEC.md section 5: every source returns parsed debits since the cursor, in one shape.
describe('signalReaders: readSince', () => {
  const debitSms = (id: string, at: string, sender = 'AX-HDFCBK'): InboxSms => ({
    id, sender, receivedAt: at, body: `Rs.200.00 debited from a/c **1234 on 20-12-26 to VPA tea@okaxis(UPI Ref No ${REF}). Not you? Call 18002586161`,
  });
  const smsSignal = (id: string, at: string): ReadSignal => ({
    id, source: 'sms', app: null, sender: 'AX-HDFCBK', receivedAt: at, amount: 20000, payeeUpiId: 'tea@okaxis', payeeName: null, upiRef: REF, ...NO_ORIGIN,
    // SPEC.md section 5, tracked accounts: an SMS names its bank (from the header) and account.
    bankId: 'hdfc', accountLast4: '1234',
  });
  const notif = (id: string, postedAt: string): NotificationSignal => ({ id, app: 'gpay', postedAt, amount: 12000, payeeUpiId: null, payeeName: 'Swiggy', upiRef: null });

  it.each<{ case: string; setup: Setup; sms: ReadSignal[]; notification: ReadSignal[] }>([
    { case: 'nothing received', setup: {}, sms: [], notification: [] },
    {
      case: 'a debit SMS at the cursor is read, with its sender trimmed; one before it is not',
      setup: { inbox: [debitSms('before', '2026-12-20T04:29:59.999Z'), debitSms('s1', FROM, ' AX-HDFCBK ')] },
      sms: [smsSignal('s1', FROM)], notification: [],
    },
    {
      case: 'personal and credit SMS are dropped',
      setup: {
        inbox: [
          { ...debitSms('personal', FROM), sender: '+919876543210' },
          { id: 'credit', sender: 'AX-HDFCBK', receivedAt: FROM, body: 'Rs.500.00 credited to a/c XX1234 from VPA friend@oksbi (UPI 612345678908)' },
        ],
      },
      sms: [], notification: [],
    },
    {
      case: 'a notification is read at its post time, with the app name as sender',
      setup: { notifications: [notif('n-before', '2026-12-20T04:29:59.999Z'), notif('n-1', FROM)] },
      sms: [],
      notification: [{ id: 'n-1', source: 'notification', app: 'gpay', sender: 'GPay', receivedAt: FROM, amount: 12000, payeeUpiId: null, payeeName: 'Swiggy', upiRef: null, ...NO_ORIGIN }],
    },
  ])('$case', async ({ setup: s, sms, notification }) => {
    const readers = await setup(s);
    await expect(readers.sms.readSince(FROM)).resolves.toEqual(sms);
    await expect(readers.notification.readSince(FROM)).resolves.toEqual(notification);
  });
});

// SPEC.md section 5, bank email: the scan reads debits a fetch queued, by when they were queued.
describe('signalReaders: bank email', () => {
  const emailSignal = (id: string, receivedAt: string): ReadSignal => ({
    id, source: 'email', app: null, sender: 'HDFC Bank', receivedAt, amount: 20000, payeeUpiId: 'tea@okaxis', payeeName: null, upiRef: REF,
    bankId: 'hdfc', accountLast4: '4321', mailboxId: 'mb1', messageId: id,
  });
  const HOURS_AGO = '2026-12-20T01:00:00.000Z';

  it.each<{ case: string; queued: { signal: ReadSignal; at: string }[]; prepare: boolean; read: string[] }>([
    { case: 'nothing queued: off', queued: [], prepare: false, read: [] },
    { case: 'queued at the cursor: read', queued: [{ signal: emailSignal('e-mb1-m1', FROM), at: FROM }], prepare: true, read: ['e-mb1-m1'] },
    { case: 'queued now for a payment hours ago: read, by queue time not signal time', queued: [{ signal: emailSignal('e-mb1-m1', HOURS_AGO), at: NOW }], prepare: true, read: ['e-mb1-m1'] },
    { case: 'queued before the cursor: read by an earlier scan', queued: [{ signal: emailSignal('e-mb1-m1', FROM), at: '2026-12-20T04:29:59.999Z' }], prepare: true, read: [] },
    { case: 'queued twice: the later copy only', queued: [{ signal: emailSignal('e-mb1-m1', FROM), at: '2026-12-20T04:29:00.000Z' }, { signal: emailSignal('e-mb1-m1', FROM), at: NOW }], prepare: true, read: ['e-mb1-m1'] },
    { case: 'queued more than a day before the newest: dropped', queued: [{ signal: emailSignal('e-mb1-old', FROM), at: '2026-12-19T04:29:00.000Z' }, { signal: emailSignal('e-mb1-m2', FROM), at: NOW }], prepare: true, read: ['e-mb1-m2'] },
  ])('$case', async ({ queued, prepare, read }) => {
    const readers = await setup({});
    for (const q of queued) await readers.queue.push([q.signal], q.at);
    await expect(readers.email.prepare()).resolves.toBe(prepare);
    expect((await readers.email.readSince(FROM)).map((s) => s.id)).toEqual(read);
  });

  // Ticket 15: a background fetch runs in a JS process that ends before the next scan.
  it('queued by a fetch in another process (a background wake): read', async () => {
    const readers = await setup({});
    const settings = new SettingsService(readers.repos.settings, fixedClock(NOW));
    await new EmailSignalQueue(settings).push([emailSignal('e-mb1-m1', FROM)], NOW);
    await expect(readers.email.prepare()).resolves.toBe(true);
    expect((await readers.email.readSince(FROM)).map((s) => s.id)).toEqual(['e-mb1-m1']);
  });
});
