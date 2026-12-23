// Service registry. Every repository and service is listed here once, in PR1, so parallel PRs
// only edit their own service and repository files. Add a field here only through the coordinator.
import type { AuthRepository } from '@/repositories/auth';
import type { BackgroundJobsRepository } from '@/repositories/background-jobs';
import type { BackgroundLogRepository } from '@/repositories/background-log';
import type { PaymentSignalsRepository } from '@/repositories/payment-signals';
import type { CalendarRepository } from '@/repositories/calendar';
import type { CameraRepository } from '@/repositories/camera';
import type { DeviceSettingsRepository } from '@/repositories/device-settings';
import type { EntriesRepository } from '@/repositories/entries';
import type { FilesRepository } from '@/repositories/files';
import type { HapticsRepository } from '@/repositories/haptics';
import type { MailRepository } from '@/repositories/mail';
import type { MaintenanceRepository } from '@/repositories/maintenance';
import type { PaymentNotificationsRepository } from '@/repositories/payment-notifications';
import type { PhoneNotificationsRepository } from '@/repositories/phone-notifications';
import type { QrImageRepository } from '@/repositories/qr-image';
import type { RemindersRepository } from '@/repositories/reminders';
import type { SettingsRepository } from '@/repositories/settings';
import type { SharerRepository } from '@/repositories/sharer';
import type { SmsInboxRepository } from '@/repositories/sms-inbox';
import type { SubscriptionDeviceRepository } from '@/repositories/subscription-device';
import type { SubscriptionsRepository } from '@/repositories/subscriptions';
import type { TrackedAccountsRepository } from '@/repositories/tracked-accounts';
import type { UpiAppsRepository } from '@/repositories/upi-apps';
import type { WalletCardRepository } from '@/repositories/wallet-card';
import type { WalletsRepository } from '@/repositories/wallets';

import { AuthService } from './auth-service';
import { BackgroundLogService } from './background-log';
import type { Clock } from './clock';
import { CycleService } from './cycle-service';
import { DataService } from './data-service';
import { AppEvents } from './events';
import { HapticsService } from './haptics-service';
import type { IdGenerator } from './ids';
import { LedgerService } from './ledger-service';
import { FasterEmailService } from './gmail-trigger';
import { EmailSignalQueue, MailSyncService } from './mail-sync';
import { OnboardingService } from './onboarding-service';
import { PastMailReader } from './past-mail';
import { PaymentDetectionService } from './payment-detection-service';
import { PaymentService } from './payment-service';
import { RepeatingJob } from './repeating-job';
import { ReviewService } from './review-service';
import { SavingsGoalService } from './savings-goal';
import { SetupCardService } from './setup-card';
import { SettingsService } from './settings-service';
import { SignalSimulatorService } from './signal-simulator';
import { SmsService } from './sms-service';
import { SubscriptionService } from './subscription-service';
import { TrackedAccountsService } from './tracked-accounts';
import { SpendingService } from './spending';
import { spendingSources } from './spending-sources';
import { timerWait, type Wait } from './wait';
import { WalletService } from './wallet-service';

export type Repositories = {
  auth: AuthRepository;
  settings: SettingsRepository;
  wallets: WalletsRepository;
  entries: EntriesRepository;
  paymentSignals: PaymentSignalsRepository;
  maintenance: MaintenanceRepository;
  smsInbox: SmsInboxRepository;
  walletCard: WalletCardRepository;
  paymentNotifications: PaymentNotificationsRepository;
  deviceSettings: DeviceSettingsRepository;
  upiApps: UpiAppsRepository;
  sharer: SharerRepository;
  qrImage: QrImageRepository;
  camera: CameraRepository;
  files: FilesRepository;
  haptics: HapticsRepository;
  /** Connected mailboxes for bank email (.scratch/bank-email/spec.md, mail access). */
  mail: MailRepository;
  /** Bank accounts seen in signals, and whether their debits count (SPEC.md section 5, tracked accounts). */
  trackedAccounts: TrackedAccountsRepository;
  /** Notifications bapp posts on the phone: the new-account question (SPEC.md section 5). */
  phoneNotifications: PhoneNotificationsRepository;
  /** Wakes bapp with no screen for background fetches (ticket 15). */
  backgroundJobs: BackgroundJobsRepository;
  /** The last 200 background events, on the device (ticket 15 follow-up). */
  backgroundLog: BackgroundLogRepository;
  /** Paid plans and free trials (SPEC.md section 15). */
  subscriptions: SubscriptionsRepository;
  /** The reminders and calendar events this phone holds. */
  subscriptionDevice: SubscriptionDeviceRepository;
  reminders: RemindersRepository;
  /** The phone's calendars, for the calendar backup. */
  calendar: CalendarRepository;
};

export type ServiceDeps = {
  clock: Clock;
  ids: IdGenerator;
  /** Shared services a use case may call, such as settings for `lastCycleKey`. */
  settings: SettingsService;
  haptics: HapticsService;
  /** Emit after every successful write that a screen may be showing. */
  events: AppEvents;
};

export type Services = {
  /** Hooks subscribe here to re-read after another screen or service writes. */
  events: AppEvents;
  auth: AuthService;
  settings: SettingsService;
  haptics: HapticsService;
  wallets: WalletService;
  /** Onboarding's last step: saves the wallets, the UPI apps and the goal. */
  onboarding: OnboardingService;
  /** The savings goal: Settings reads, edits and removes it. */
  savingsGoal: SavingsGoalService;
  /** Home's Finish setup card: bank SMS, Gmail and the wallet card. */
  setupCard: SetupCardService;
  ledger: LedgerService;
  cycle: CycleService;
  payments: PaymentService;
  /** Payment detection setup: onboarding, the Finish setup card and Settings > Payment detection. */
  paymentDetection: PaymentDetectionService;
  /** The scan: reads every signal source, matches, pairs and places signals. */
  sms: SmsService;
  /** To review: assign or ignore signals no wallet was found for. */
  review: ReviewService;
  /** Bank email: fetches connected mailboxes and queues debits for the scan. Refresh. */
  mailSync: MailSyncService;
  /** The repeating background job, held for bank email and for subscription reminders. */
  repeatingJob: RepeatingJob;
  /** The web dev panels that simulate a bank SMS, a UPI notification or a bank email. */
  simulator: SignalSimulatorService;
  /** Tracked accounts: the first pick, and Track or Ignore in Settings or on the new-account notification. */
  trackedAccounts: TrackedAccountsService;
  /** Ticket 17: "Faster email detection", the listener's Gmail watch, on or off. */
  fasterEmail: FasterEmailService;
  /** Settings > Payment detection > Background checks: the background log. */
  backgroundLog: BackgroundLogService;
  /** The last 30 days of payments by shop, from bank SMS and Gmail: onboarding's "Where it goes" and Category check. */
  spending: SpendingService;
  /** Subscriptions: add, answer, cancel, and the reminders, events and charges that follow. */
  subscriptions: SubscriptionService;
  data: DataService;
};

/** Builds every service from repository interfaces. Pass memory repositories in tests. */
export function createServices(repos: Repositories, base: { clock: Clock; ids: IdGenerator; /** How a slow read waits. Tests move the clock instead. */ wait?: Wait }): Services {
  const settings = new SettingsService(repos.settings, base.clock);
  const haptics = new HapticsService(repos.haptics);
  const events = new AppEvents();
  const deps: ServiceDeps = { clock: base.clock, ids: base.ids, settings, haptics, events };
  const emailQueue = new EmailSignalQueue(settings);
  const sms = new SmsService(repos, deps, emailQueue);
  const repeatingJob = new RepeatingJob(repos, deps);
  const mailSync = new MailSyncService(repos, deps, emailQueue, sms, repeatingJob);
  const wallets = new WalletService(repos, deps);
  const paymentDetection = new PaymentDetectionService(repos, deps);
  const pastMail = new PastMailReader(repos, deps, base.wait ?? timerWait);
  const sources = spendingSources(repos, { settings, paymentDetection, mailSync, pastMail });
  return {
    events,
    auth: new AuthService(repos.auth),
    settings,
    haptics,
    wallets,
    onboarding: new OnboardingService(repos, deps, wallets),
    savingsGoal: new SavingsGoalService(deps),
    setupCard: new SetupCardService(deps, sources, paymentDetection),
    ledger: new LedgerService(repos, deps),
    cycle: new CycleService(repos, deps),
    payments: new PaymentService(repos, deps),
    paymentDetection,
    sms,
    review: new ReviewService(repos, deps),
    mailSync,
    repeatingJob,
    simulator: new SignalSimulatorService(repos, deps, sms),
    trackedAccounts: new TrackedAccountsService(repos, deps, sms),
    fasterEmail: new FasterEmailService(repos, deps),
    backgroundLog: new BackgroundLogService(repos, base.clock),
    spending: new SpendingService(repos, deps, sources),
    subscriptions: new SubscriptionService(repos, deps, repeatingJob),
    data: new DataService(repos, deps),
  };
}
