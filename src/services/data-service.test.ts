import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { memoryRepositories, testServices } from '@/testing/services';
import type { Mailbox, MailMessage } from '@/types/mail';
import type { Settings } from '@/types/settings';

import { movableClock } from './clock';

import { buildExport, exportFileName, nextResetStep, type ResetAction, type ResetStep } from './data-service';
import type { AppEvent } from './events';
import { EMPTY_BACKGROUND_STATE, EMPTY_FETCH_STATE } from './fetch-policy';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { DEFAULT_SETTINGS } from './settings-service';

const NOW = '2026-11-26T04:30:00.000Z';

// SPEC.md section 8, Data > Export: the file name carries the local day.
describe('exportFileName', () => {
  it.each<{ case: string; now: string; expected: string }>([
    { case: 'local day of a morning time', now: NOW, expected: 'bapp-export-2026-11-26.json' },
    { case: 'local midnight is already the next day', now: '2026-11-26T18:30:00.000Z', expected: 'bapp-export-2026-11-27.json' },
    { case: 'one ms before local midnight is still today', now: '2026-11-26T18:29:59.999Z', expected: 'bapp-export-2026-11-26.json' },
  ])('$case', ({ now, expected }) => {
    expect(exportFileName(now)).toBe(expected);
  });
});

// SPEC.md section 8, Data > Export: all tables as JSON.
describe('buildExport', () => {
  it.each<{ case: string; tables: Record<string, unknown[]>; expected: object }>([
    { case: 'no tables', tables: {}, expected: { app: 'bapp', format: 1, exportedAt: NOW, tables: {} } },
    { case: 'empty table is kept', tables: { wallets: [] }, expected: { app: 'bapp', format: 1, exportedAt: NOW, tables: { wallets: [] } } },
    {
      case: 'rows are kept as given',
      tables: { wallets: [{ id: 'w1', monthlyAmount: 100000 }], settings: [{ key: 'theme', value: 'dark' }] },
      expected: { app: 'bapp', format: 1, exportedAt: NOW, tables: { wallets: [{ id: 'w1', monthlyAmount: 100000 }], settings: [{ key: 'theme', value: 'dark' }] } },
    },
    {
      // SPEC.md section 5, bank email privacy: the masked sample leaves the phone only through Share sample.
      case: 'unreadable bank emails stay on the device',
      tables: { settings: [{ key: 'theme', value: 'dark' }, { key: 'unreadableEmails', value: { hdfc: { count: 1, seen: ['mb1/m1'], sample: { from: 'a@b.in', subject: 'UPI', body: 'Dear RAVI' } } } }] },
      expected: { app: 'bapp', format: 1, exportedAt: NOW, tables: { settings: [{ key: 'theme', value: 'dark' }] } },
    },
    {
      // Ticket 15: working state for the next scan and the background wakes.
      case: 'queued email signals and background wake state stay on the device',
      tables: { settings: [{ key: 'emailQueue', value: [] }, { key: 'theme', value: 'dark' }, { key: 'backgroundFetch', value: { waits: {}, nextScheduleAt: null } }] },
      expected: { app: 'bapp', format: 1, exportedAt: NOW, tables: { settings: [{ key: 'theme', value: 'dark' }] } },
    },
    {
      // Ticket 19: device-only, like the other bank email state; it names emails in your mailbox.
      case: 'unsupported-bank counts stay on the device',
      tables: { settings: [{ key: 'theme', value: 'dark' }, { key: 'unsupportedBanks', value: { canara: { name: 'Canara Bank', count: 1, seen: ['mb1/c1'], latest: { mailboxId: 'mb1', messageId: 'c1', receivedAt: NOW } } } }] },
      expected: { app: 'bapp', format: 1, exportedAt: NOW, tables: { settings: [{ key: 'theme', value: 'dark' }] } },
    },
  ])('$case', ({ tables, expected }) => {
    expect(JSON.parse(buildExport(tables, NOW))).toEqual(expected);
  });
});

// SPEC.md section 8, Data > Export: write the file, then open the share sheet when there is one.
describe('DataService.exportJson', () => {
  it.each<{ case: string; canShare: boolean; expected: { shared: boolean; shareCalls: number } }>([
    { case: 'share sheet available: file is shared as JSON', canShare: true, expected: { shared: true, shareCalls: 1 } },
    { case: 'no share sheet (web): file is only written', canShare: false, expected: { shared: false, shareCalls: 0 } },
  ])('$case', async ({ canShare, expected }) => {
    const { repos, services } = testServices(NOW);
    const tables = { wallets: [{ id: 'w1' }], entries: [] };
    repos.maintenance.exportAll = async () => tables;
    repos.sharer.isAvailable = async () => canShare;

    const result = await services.data.exportJson();

    expect(result).toEqual({ fileName: 'bapp-export-2026-11-26.json', uri: 'memory://files/bapp-export-2026-11-26.json', shared: expected.shared });
    expect(JSON.parse(repos.files.written.get('bapp-export-2026-11-26.json')!)).toEqual({ app: 'bapp', format: 1, exportedAt: NOW, tables });
    expect(repos.sharer.shared).toHaveLength(expected.shareCalls);
    if (expected.shareCalls) expect(repos.sharer.shared[0]).toEqual({ uri: result.uri, mimeType: 'application/json' });
  });

  it.each<{ case: string; fail: 'export' | 'write' | 'share'; message: string }>([
    { case: 'database read fails', fail: 'export', message: 'disk I/O error' },
    { case: 'file write fails', fail: 'write', message: 'No space left' },
    { case: 'share sheet fails', fail: 'share', message: 'Share cancelled by system' },
  ])('$case: the error reaches the screen', async ({ fail, message }) => {
    const { repos, services } = testServices(NOW);
    const boom = async (): Promise<never> => {
      throw new Error(message);
    };
    if (fail === 'export') repos.maintenance.exportAll = boom;
    if (fail === 'write') repos.files.writeText = boom;
    if (fail === 'share') repos.sharer.shareFile = boom;

    await expect(services.data.exportJson()).rejects.toThrow(message);
  });
});

// SPEC.md section 8, Data > Reset app: two-step confirm.
describe('nextResetStep', () => {
  it.each<{ case: string; step: ResetStep; action: ResetAction; expected: ResetStep }>([
    { case: 'tap Reset app asks the first question', step: 'idle', action: 'start', expected: 'confirm' },
    { case: 'continue from the first question asks the last one', step: 'confirm', action: 'continue', expected: 'final' },
    { case: 'continue on the last question stays there (caller resets)', step: 'final', action: 'continue', expected: 'final' },
    { case: 'cancel the first question', step: 'confirm', action: 'cancel', expected: 'idle' },
    { case: 'cancel the last question', step: 'final', action: 'cancel', expected: 'idle' },
    { case: 'a second start does not skip the first question', step: 'confirm', action: 'start', expected: 'confirm' },
    { case: 'start while on the last question keeps it', step: 'final', action: 'start', expected: 'final' },
    { case: 'continue with nothing open does nothing', step: 'idle', action: 'continue', expected: 'idle' },
    { case: 'cancel with nothing open does nothing', step: 'idle', action: 'cancel', expected: 'idle' },
  ])('$case', ({ step, action, expected }) => {
    expect(nextResetStep(step, action)).toBe(expected);
  });
});

// SPEC.md section 8, Data > Reset app: deletes everything and returns to onboarding.
describe('DataService.reset', () => {
  it('clears every table, restores every default and tells open screens', async () => {
    const { repos, services } = testServices(NOW);
    const stored: Partial<Settings> = { theme: 'dark', tileStyle: 'vivid', haptics: false, upiApps: ['gpay'], preferredUpiApp: 'gpay', onboardedAt: NOW, lastCycleKey: '2026-11', smsEnabled: true, lastSmsScanAt: NOW, scanCamera: 'front' };
    for (const [key, value] of Object.entries(stored)) await services.settings.set(key as keyof Settings, value as never);
    const changedKeys: string[] = [];
    services.settings.subscribe((key) => changedKeys.push(key));
    const events: AppEvent['type'][] = [];
    services.events.subscribe((event) => events.push(event.type));

    await services.data.reset();

    expect(repos.maintenance.resets).toBe(1);
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      await expect(services.settings.get(key)).resolves.toEqual(DEFAULT_SETTINGS[key]);
    }
    expect(changedKeys).toHaveLength(Object.keys(DEFAULT_SETTINGS).length);
    expect(changedKeys.at(-1)).toBe('onboardedAt');
    await expect(services.settings.isOnboarded()).resolves.toBe(false);
    expect(events).toEqual(['wallets-changed', 'entries-changed', 'review-changed', 'accounts-changed']);
  });

  it('a failed delete throws and leaves the settings untouched', async () => {
    const { repos, services } = testServices(NOW);
    await services.settings.set('onboardedAt', NOW);
    repos.maintenance.resetAll = async () => {
      throw new Error('database is locked');
    };

    await expect(services.data.reset()).rejects.toThrow('database is locked');
    await expect(services.settings.isOnboarded()).resolves.toBe(true);
  });
});

// SPEC.md section 8, Reset app, and .scratch/bank-email/spec.md (architecture review bug 5): reset
// clears every device store, not only the database.
describe('DataService.reset: device stores', () => {
  const T = '2026-12-14T05:00:00.000Z';
  const MAILBOX: Mailbox = { id: 'mb1', address: 'me@example.com', state: 'connected', connectedAt: '2026-12-01T00:00:00.000Z' };
  const email = (id: string, sentence: string): MailMessage => ({
    id, from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: 'You have done a UPI txn', receivedAt: T, sentAt: T,
    body: `Dear Customer,\n\n${sentence}\n\nWarm Regards,\nHDFC Bank`,
  });
  const UNREADABLE = 'Your account 4321 has been debited for a UPI txn on 14-12-26.';
  const DEBIT = 'Rs.85.00 has been debited from account 4321 to VPA ravi@okicici RAVI KUMAR on 14-12-26. Your UPI transaction reference number is 634800000001.';

  function setup() {
    const clock = movableClock('2026-12-14T05:03:00.000Z');
    const mail = new MemoryMailRepository([MAILBOX], () => clock.now());
    const paymentNotifications = new MemoryPaymentNotificationsRepository('granted');
    const repos = { ...memoryRepositories(), mail, paymentNotifications };
    const services = createServices(repos, { clock, ids: sequentialIds() });
    return { clock, mail, paymentNotifications, repos, services };
  }

  it('clears notification samples, connected mailboxes, fetch state, unreadable and unsupported counts, and tracked accounts', async () => {
    const { mail, paymentNotifications, repos, services } = setup();
    await services.settings.set('onboardedAt', MAILBOX.connectedAt);
    paymentNotifications.simulate(null, { app: 'gpay', postedAt: T, title: '₹### paid to Swiggy', body: 'Ref ####', parsed: true });
    mail.deliver('mb1', email('m1', UNREADABLE));
    mail.deliver('mb1', email('m2', DEBIT));
    mail.deliver('mb1', { id: 'c1', from: 'alerts@canarabank.bank.in', subject: 'Debit alert', body: 'debited', receivedAt: T, sentAt: T });
    // Fetched, so the debit waits in the queue for a scan, the unreadable alert and the Canara alert are counted.
    await services.mailSync.fetch('refresh');
    expect((await services.settings.get('unreadableEmails')).hdfc.count).toBe(1);
    expect((await services.settings.get('unsupportedBanks')).canara.count).toBe(1);
    // The first sync noted the alert's account; you then picked it.
    await services.trackedAccounts.pick([{ bankId: 'hdfc', last4: '4321' }]);
    expect((await services.trackedAccounts.view()).accounts.map((a) => a.state)).toEqual(['tracked']);
    // Leaving holds the repeating background job; a background check wrote a log line.
    await services.mailSync.left();
    await repos.backgroundLog.append({ event: 'nothing-due', at: T });

    await services.data.reset();

    await expect(paymentNotifications.listSamples()).resolves.toEqual([]);
    await expect(mail.listMailboxes()).resolves.toEqual([]);
    await expect(services.settings.get('unreadableEmails')).resolves.toEqual({});
    await expect(services.paymentDetection.unreadableEmails()).resolves.toBeNull();
    await expect(services.paymentDetection.unsupportedBanks()).resolves.toEqual([]);
    await expect(services.settings.get('mailFetch')).resolves.toEqual(EMPTY_FETCH_STATE);
    // Ticket 09: tracked accounts and the pick are gone, so the next install asks again.
    await expect(repos.trackedAccounts.list()).resolves.toEqual([]);
    await expect(services.trackedAccounts.view()).resolves.toEqual({ picked: false, accounts: [] });
    // Ticket 15: no background job, no background state and no background log line survive.
    expect({ repeatMs: repos.backgroundJobs.repeatMs, wake: repos.backgroundJobs.next }).toEqual({ repeatMs: null, wake: null });
    await expect(services.settings.get('backgroundFetch')).resolves.toEqual(EMPTY_BACKGROUND_STATE);
    await expect(repos.backgroundLog.list()).resolves.toEqual([]);
    // The queued debit from before the reset never reaches a scan.
    await services.sms.scanAndMatch();
    await expect(repos.paymentSignals.get('e-mb1-m2')).resolves.toBeNull();
  });

  it('a fetch running when Reset is tapped finishes first, and nothing it found survives', async () => {
    const { mail, services } = setup();
    await services.settings.set('onboardedAt', MAILBOX.connectedAt);
    mail.deliver('mb1', email('m1', UNREADABLE));
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const read = mail.read.bind(mail);
    mail.read = async (mailboxId, messageId) => {
      await gate;
      return read(mailboxId, messageId);
    };

    const fetching = services.mailSync.fetch('refresh');
    const resetting = services.data.reset();
    release();
    await Promise.all([fetching, resetting]);

    await expect(services.settings.get('unreadableEmails')).resolves.toEqual({});
    await expect(mail.listMailboxes()).resolves.toEqual([]);
  });

  it('a mailbox that cannot be revoked fails the reset before anything is deleted', async () => {
    const { mail, repos, services } = setup();
    await services.settings.set('onboardedAt', MAILBOX.connectedAt);
    mail.disconnectAll = async () => {
      throw new Error('Network unavailable');
    };

    await expect(services.data.reset()).rejects.toThrow('Network unavailable');
    expect(repos.maintenance.resets).toBe(0);
    await expect(services.settings.isOnboarded()).resolves.toBe(true);
  });

  it('a mailbox that cannot be revoked keeps fetch state and queued debits', async () => {
    const { mail, repos, services } = setup();
    await services.settings.set('onboardedAt', MAILBOX.connectedAt);
    mail.deliver('mb1', email('m2', DEBIT));
    await services.mailSync.fetch('refresh');
    const reads = mail.calls.filter((c) => c.kind === 'read').length;
    mail.disconnectAll = async () => {
      throw new Error('Network unavailable');
    };

    await expect(services.data.reset()).rejects.toThrow('Network unavailable');
    // The debit found before the failed reset still reaches the scan.
    await services.sms.scanAndMatch();
    await expect(repos.paymentSignals.get('e-mb1-m2')).resolves.not.toBeNull();
    // Fetch state survived: the next fetch does not read the same email again.
    await services.mailSync.fetch('refresh');
    expect(mail.calls.filter((c) => c.kind === 'read')).toHaveLength(reads);
  });
});
