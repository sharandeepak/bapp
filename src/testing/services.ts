// Test helper: every repository as an in-memory fake, and services built on them.
import { LocalAuthRepository } from '@/repositories/auth/local';
import { MemoryBackgroundJobsRepository } from '@/repositories/background-jobs/memory';
import { MemoryBackgroundLogRepository } from '@/repositories/background-log/memory';
import { MemoryPaymentSignalsRepository } from '@/repositories/payment-signals/memory';
import { MemoryCalendarRepository } from '@/repositories/calendar/memory';
import { MemoryCameraRepository } from '@/repositories/camera/memory';
import { MemoryDeviceSettingsRepository } from '@/repositories/device-settings/memory';
import { MemoryEntriesRepository } from '@/repositories/entries/memory';
import { MemoryFilesRepository } from '@/repositories/files/memory';
import { MemoryHapticsRepository } from '@/repositories/haptics/memory';
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryMaintenanceRepository } from '@/repositories/maintenance/memory';
import { MemoryPaymentNotificationsRepository } from '@/repositories/payment-notifications/memory';
import { MemoryPhoneNotificationsRepository } from '@/repositories/phone-notifications/memory';
import { MemoryQrImageRepository } from '@/repositories/qr-image/memory';
import { MemoryRemindersRepository } from '@/repositories/reminders/memory';
import { MemorySettingsRepository } from '@/repositories/settings/memory';
import { MemorySharerRepository } from '@/repositories/sharer/memory';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { MemorySubscriptionDeviceRepository } from '@/repositories/subscription-device/memory';
import { MemorySubscriptionsRepository } from '@/repositories/subscriptions/memory';
import { MemoryTrackedAccountsRepository } from '@/repositories/tracked-accounts/memory';
import { MemoryUpiAppsRepository } from '@/repositories/upi-apps/memory';
import { MemoryWalletCardRepository } from '@/repositories/wallet-card/memory';
import { MemoryWalletsRepository } from '@/repositories/wallets/memory';

import { fixedClock } from '@/services/clock';
import { sequentialIds } from '@/services/ids';
import { createServices } from '@/services';

export function memoryRepositories() {
  const entries = new MemoryEntriesRepository();
  return {
    auth: new LocalAuthRepository(),
    settings: new MemorySettingsRepository(),
    wallets: new MemoryWalletsRepository(),
    entries,
    paymentSignals: new MemoryPaymentSignalsRepository(entries),
    maintenance: new MemoryMaintenanceRepository(),
    smsInbox: new MemorySmsInboxRepository(),
    walletCard: new MemoryWalletCardRepository(),
    paymentNotifications: new MemoryPaymentNotificationsRepository(),
    deviceSettings: new MemoryDeviceSettingsRepository(),
    upiApps: new MemoryUpiAppsRepository(),
    sharer: new MemorySharerRepository(),
    qrImage: new MemoryQrImageRepository(),
    camera: new MemoryCameraRepository(),
    files: new MemoryFilesRepository(),
    haptics: new MemoryHapticsRepository(),
    mail: new MemoryMailRepository(),
    trackedAccounts: new MemoryTrackedAccountsRepository(),
    phoneNotifications: new MemoryPhoneNotificationsRepository(),
    backgroundJobs: new MemoryBackgroundJobsRepository(),
    backgroundLog: new MemoryBackgroundLogRepository(),
    subscriptions: new MemorySubscriptionsRepository(entries),
    subscriptionDevice: new MemorySubscriptionDeviceRepository(),
    reminders: new MemoryRemindersRepository(),
    calendar: new MemoryCalendarRepository(),
  };
}

/** Services on memory repositories with a fixed clock and sequential ids. Returns both for assertions. */
export function testServices(now = '2026-12-01T04:30:00.000Z') {
  const repos = memoryRepositories();
  const services = createServices(repos, { clock: fixedClock(now), ids: sequentialIds() });
  return { repos, services };
}
