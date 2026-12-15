// Payment signal types from .scratch/payment-signals/spec.md.
import type { Paise } from './ledger';
import type { ParsedDebitSms, SignalOrigin } from './payments';
import type { UpiAppId } from './settings';

/** Where a payment signal came from. All three are stored in `payment_signals`. */
export type SignalSource = 'sms' | 'notification' | 'email';

/** What the native notification listener reports, for Settings > Payment detection. Times are ISO 8601 UTC. */
export type NotificationListenerStatus = {
  /** Android has the listener bound right now. False after a force stop until bapp opens again. */
  connected: boolean;
  /** When Android last connected the listener. Null when it never has. */
  connectedAt: string | null;
  /** The newest payment notification seen from any selected UPI app. */
  lastPaymentAt: string | null;
  /** The newest payment notification seen per app. An app with one is "Working". */
  lastPaymentByApp: Partial<Record<UpiAppId, string>>;
};

export const NO_LISTENER_STATUS: NotificationListenerStatus = {
  connected: false,
  connectedAt: null,
  lastPaymentAt: null,
  lastPaymentByApp: {},
};

/** A notification as a UPI app posted it. Only the parser and the dev panel see the text. */
export type UpiNotification = { app: UpiAppId; title: string; body: string; postedAt: string };

/**
 * A payment notification the listener parsed on the phone. The text is never kept. `id` starts
 * with `n-`, so it never clashes with an Android SMS id. An update of the same notification keeps its id.
 */
export type NotificationSignal = ParsedDebitSms & { id: string; app: UpiAppId; postedAt: string };

/** Story 28: one saved notification, digits masked. `parsed` says whether it read as a payment. */
export type NotificationSample = { app: UpiAppId; postedAt: string; title: string; body: string; parsed: boolean };

/** What the listener keeps: payments from `apps` when `enabled`, and samples when `samples`. */
export type NotificationReaderConfig = { enabled: boolean; apps: UpiAppId[]; samples: boolean };

/**
 * Ticket 17, faster email detection: whether the listener watches the Gmail app, and the supported
 * banks' sender names (as `senderKey` keys) whose notifications ask for a fetch.
 */
export type GmailTriggerConfig = { enabled: boolean; senderNames: string[] };

/** Merchant memory by payee name, for signals with no payee UPI ID. `nameKey` is normalised. */
export type MerchantNameMemory = { nameKey: string; walletId: string; lastName: string };

/**
 * A payment signal as a signal reader returns it: one shape for every source. `receivedAt` is the
 * signal time. `sender` is the bank sender ID, the UPI app's name for a notification, or the bank's
 * name for a bank email.
 */
export type ReadSignal = ParsedDebitSms & SignalOrigin & { id: string; source: SignalSource; app: UpiAppId | null; sender: string; receivedAt: string };

/** A signal as the duplicate rule sees it. `at` is when it arrived. */
export type SignalKey = { source: SignalSource; amount: Paise; upiRef: string | null; payeeUpiId: string | null; at: string };
