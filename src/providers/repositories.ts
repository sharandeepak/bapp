// Picks the concrete repository for each interface. Each folder's `create.ts` decides
// (SQLite, device, web fake or memory), so the PR that owns a repository swaps it in
// without editing this file.
import { LocalAuthRepository } from '@/repositories/auth/local';
import { createBackgroundJobsRepository } from '@/repositories/background-jobs/create';
import { createBackgroundLogRepository } from '@/repositories/background-log/create';
import { createPaymentSignalsRepository } from '@/repositories/payment-signals/create';
import { createCameraRepository } from '@/repositories/camera/create';
import type { AppDb } from '@/repositories/db/client';
import { createDeviceSettingsRepository } from '@/repositories/device-settings/create';
import { createEntriesRepository } from '@/repositories/entries/create';
import { createFilesRepository } from '@/repositories/files/create';
import { createHapticsRepository } from '@/repositories/haptics/create';
import { createMailRepository } from '@/repositories/mail/create';
import { createMaintenanceRepository } from '@/repositories/maintenance/create';
import { createMerchantsRepository } from '@/repositories/merchants/create';
import { createPaymentNotificationsRepository } from '@/repositories/payment-notifications/create';
import { createPhoneNotificationsRepository } from '@/repositories/phone-notifications/create';
import { createQrImageRepository } from '@/repositories/qr-image/create';
import { createSettingsRepository } from '@/repositories/settings/create';
import { createSharerRepository } from '@/repositories/sharer/create';
import { createSmsInboxRepository } from '@/repositories/sms-inbox/create';
import { createTrackedAccountsRepository } from '@/repositories/tracked-accounts/create';
import { createUpiAppsRepository } from '@/repositories/upi-apps/create';
import { createWalletCardRepository } from '@/repositories/wallet-card/create';
import { createWalletsRepository } from '@/repositories/wallets/create';
import type { Repositories } from '@/services';

export function createRepositories(db: AppDb): Repositories {
  const entries = createEntriesRepository(db);
  return {
    auth: new LocalAuthRepository(),
    settings: createSettingsRepository(db),
    wallets: createWalletsRepository(db),
    entries,
    merchants: createMerchantsRepository(db),
    paymentSignals: createPaymentSignalsRepository(db, entries),
    maintenance: createMaintenanceRepository(db),
    smsInbox: createSmsInboxRepository(),
    walletCard: createWalletCardRepository(),
    paymentNotifications: createPaymentNotificationsRepository(),
    deviceSettings: createDeviceSettingsRepository(),
    upiApps: createUpiAppsRepository(),
    sharer: createSharerRepository(),
    qrImage: createQrImageRepository(),
    camera: createCameraRepository(),
    files: createFilesRepository(),
    haptics: createHapticsRepository(),
    mail: createMailRepository(),
    trackedAccounts: createTrackedAccountsRepository(db),
    phoneNotifications: createPhoneNotificationsRepository(),
    backgroundJobs: createBackgroundJobsRepository(),
    backgroundLog: createBackgroundLogRepository(),
  };
}
