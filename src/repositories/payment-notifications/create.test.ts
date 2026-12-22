import { requireOptionalNativeModule } from 'expo';

import { NOTIFICATION_READING } from '@/lib/features';

import { createPaymentNotificationsRepository } from './create';
import { MemoryPaymentNotificationsRepository } from './memory';
import { nativePaymentNotifications } from './native';

// A phone with the native module, where Notification access was granted before the switch-off.
// Built inside the factory: `native.ts` asks for the module on import, before this file's own code runs.
jest.mock('expo', () => {
  const listener = {
    accessAsync: jest.fn(async () => 'granted'),
    openAccessSettingsAsync: jest.fn(async () => undefined),
    statusAsync: jest.fn(async () => '{}'),
    readSinceAsync: jest.fn(async () => '[]'),
    configureAsync: jest.fn(async () => undefined),
    configureGmailAsync: jest.fn(async () => undefined),
    takeGmailRequestAsync: jest.fn(async () => 1),
  };
  return { requireOptionalNativeModule: () => listener };
});

// SPEC.md D25: with notification reading off, bapp never talks to the native listener.
describe('createPaymentNotificationsRepository', () => {
  it('is off in this build', () => {
    expect(NOTIFICATION_READING).toBe(false);
  });

  it('gives the fake on a phone that has the listener, and never calls it', async () => {
    // The phone has the listener, so only the flag keeps it out.
    expect(nativePaymentNotifications()).not.toBeNull();
    const repo = createPaymentNotificationsRepository();
    expect(repo).toBeInstanceOf(MemoryPaymentNotificationsRepository);
    await repo.configure({ enabled: true, apps: ['gpay'], samples: true });
    await repo.configureGmail({ enabled: true, senderNames: ['hdfc bank'] });
    await repo.openAccessSettings();
    await expect(repo.access()).resolves.toBe('unavailable');
    await expect(repo.status()).resolves.toMatchObject({ connected: false, lastPaymentAt: null });
    await expect(repo.readSince('2026-12-01T00:00:00.000Z')).resolves.toEqual([]);
    await expect(repo.takeGmailRequest()).resolves.toBeNull();
    const native = requireOptionalNativeModule<Record<string, jest.Mock>>('PaymentNotifications')!;
    for (const call of Object.values(native)) expect(call).not.toHaveBeenCalled();
  });
});
