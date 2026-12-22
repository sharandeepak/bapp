// Payment and SMS types from SPEC.md sections 3, 5 and 6.
import type { AccountKey, TrackedAccountState } from './accounts';
import type { Paise, WalletColorKey } from './ledger';
import type { ThemePreference, UpiAppId } from './settings';
import type { SignalSource } from './signals';

/** SPEC.md section 6: a parsed `upi://pay?...` QR. */
export type ParsedQr = {
  /** The scanned string, byte for byte. Rebuilding it can break a signed QR. */
  raw: string;
  payeeUpiId: string; // pa
  payeeName: string | null; // pn, URL-decoded
  mcc: string | null; // mc
  amount: Paise | null; // am; when present the amount is locked
  note: string | null; // tn
  ref: string | null; // tr
};

export type QrParseError = 'not_upi' | 'missing_payee' | 'invalid_amount' | 'over_limit';

/** held: a debit from an account you have not answered "Track its debits?" for (SPEC.md section 5, tracked accounts). */
export type PaymentSignalStatus = 'matched' | 'unassigned' | 'assigned' | 'ignored' | 'held';

/** A raw message from the SMS inbox. Never stored: only parsed fields are saved. */
export type InboxSms = {
  id: string; // Android SMS id
  sender: string;
  body: string;
  receivedAt: string;
};

/** SPEC.md section 5: what `parseBankSms` extracts from a debit SMS. */
export type ParsedDebitSms = {
  amount: Paise;
  payeeUpiId: string | null;
  payeeName: string | null;
  upiRef: string | null;
};

/**
 * Where a signal came from beyond its source (SPEC.md section 3, `payment_signals`). A bank email
 * sets all four; an SMS or notification sets none today.
 */
export type SignalOrigin = {
  /** The supported bank's id, such as `hdfc`, when known. */
  bankId: string | null;
  /** The account's last four digits, when the signal names the account. */
  accountLast4: string | null;
  /** Bank email only: the connected mailbox it was read from. */
  mailboxId: string | null;
  /** Bank email only: the provider's message id. */
  messageId: string | null;
};

/** An SMS or notification signal: no bank, account, mailbox or message. */
export const NO_ORIGIN: SignalOrigin = { bankId: null, accountLast4: null, mailboxId: null, messageId: null };

/** Row of the `payment_signals` table: a payment signal, from a bank SMS, a UPI app notification or a bank email. */
export type PaymentSignal = ParsedDebitSms & SignalOrigin & {
  id: string;
  /** Signal time: when the SMS arrived, the notification was posted, or the bank email's printed or sent time. */
  receivedAt: string;
  /** The bank sender ID, the UPI app's name for a notification, or the bank's name for a bank email. */
  sender: string;
  status: PaymentSignalStatus;
  entryId: string | null;
  source: SignalSource;
  /** The UPI app for a notification. Null for an SMS. */
  app: UpiAppId | null;
  /** The signal from the other source for the same payment (duplicate rule). One to one. */
  pairedId: string | null;
};

/**
 * SPEC.md section 5, payments made outside bapp: a choice made on the card. It waits on the phone
 * until the next scan applies it to the matching SMS.
 */
export type CardChoice = {
  id: string;
  amount: Paise;
  upiRef: string | null;
  payeeUpiId: string | null;
  /** When the card saw the SMS. Close to, but not always equal to, the inbox time. */
  receivedAt: string;
  /** Null means Skip: ignore the SMS. */
  walletId: string | null;
  /** auto: the card added it to a wallet found by memory or brand. user: you picked or skipped. */
  by: 'auto' | 'user';
  decidedAt: string;
};

/** One wallet as the card shows it: a tile, a row in All wallets, and the panel after Add. */
export type CardWallet = {
  id: string;
  name: string;
  icon: string;
  accent: WalletColorKey;
  /** Credits minus expires and debits (pending and confirmed) plus adjusts. Below zero when overspent. */
  left: Paise;
  /** The monthly amount. 0 means no limit ("Other"): the card shows the amount spent instead. */
  limit: Paise;
  /** Pending and confirmed debits this period. */
  spent: Paise;
  /** 0 is the most used: most debits this period, then sort order. Picks the 2 "most used" tiles. */
  rank: number;
  /** The system "Other" wallet. It always takes the last tile. */
  isOther: boolean;
};

/** What the card needs to decide and draw without opening the app. Written after every change. */
export type CardState = {
  /** "Read bank SMS" is on. A bank SMS opens a card only when this is on. */
  enabled: boolean;
  /** "Read payment notifications" is on. A UPI app notification opens a card only when this is on. */
  notificationsEnabled: boolean;
  /** The app's theme setting. "system" follows the phone. */
  theme: ThemePreference;
  /** When this period ends and wallets reset (start of next month, local time), for "22 days left". */
  resetsAt: string;
  /**
   * Active wallets in sort order. `left` and `spent` count entries only: the card itself subtracts
   * its choices that no scan has applied yet.
   */
  wallets: CardWallet[];
  /** The shop list, one group per category, each with its active wallet or null when it has none. */
  shops: CardShops[];
  /**
   * Payments made in bapp that a signal may belong to (rule 4): every pending debit, and Pay flow
   * debits confirmed within `holdKeepMs`. A signal that fits one opens no card.
   */
  holds: CardHold[];
  /**
   * Rule 6, tracked accounts: a debit opens a card only when its account counts. `picked` false
   * (before the first pick) counts every account.
   */
  accounts: { picked: boolean; list: (AccountKey & { state: TrackedAccountState })[] };
  /** Bank SMS header ("HDFCBK") to bank id, so the card finds the bank of an SMS as the app does. */
  smsBanks: Record<string, string>;
  /** The rule numbers the card applies, so Kotlin keeps no copy of them. */
  rules: CardRules;
};

/** One group of the shop list (`src/services/payee/shops.ts`) with the wallet its payments go to. */
export type CardShops = { walletId: string | null; brands: string[]; names: string[]; words: string[] };

/**
 * A payment made in bapp, as rule 4 sees it. `pending` false: the Pay flow payment is confirmed.
 * `upiRef` and `payeeUpiId` (the QR's UPI ID) rule out a signal that names another.
 */
export type CardHold = { amount: Paise; startedAt: string; pending: boolean; upiRef: string | null; payeeUpiId: string | null };

/**
 * Rule constants the native card reads from the published state instead of its own source. Each
 * comes from the TypeScript rule that owns it (`CARD_RULES` in src/services/outside-card.ts).
 */
export type CardRules = {
  /** Duplicate rule: two signals of one payment arrive within this (inclusive). */
  samePaymentMs: number;
  /** Rule 4: a bapp payment started up to this long before the signal hides the card. */
  holdBeforeMs: number;
  /** Rule 4: or up to this long after it. */
  holdAfterMs: number;
  /**
   * Rule 4 for a bank email of the same amount: a bapp payment started up to this long before it.
   * Some banks (HDFC) print only the date, so the email's time is when it was sent, which can be late.
   */
  emailHoldBeforeMs: number;
  /** Shop names this long or longer also match the start of a longer word. */
  brandPrefixMin: number;
  /** Words dropped from the end of a payee name ("Limited") before it is compared whole. */
  companyWords: string[];
  /** UPI app id to the name the card shows ("GPay"). */
  appNames: Record<UpiAppId, string>;
  /**
   * Rule 5: a bank SMS or UPI notification opens the card only when its signal time is within this
   * of now (inclusive).
   */
  freshMs: number;
  /** Rule 5 for a bank email, which reaches bapp later: its signal time is within this of now (inclusive). */
  emailFreshMs: number;
};

/**
 * A request to open the wallet card for one payment signal. The native card still applies every
 * card rule (settings, access, duplicate rule, pending bapp payment, tracked accounts).
 */
export type CardRequest = {
  signalId: string;
  source: SignalSource;
  amount: Paise;
  upiRef: string | null;
  payeeUpiId: string | null;
  payeeName: string | null;
  /** The signal time (glossary). */
  signalAt: string;
  /** Where the card says the payment was seen ("Bank email"). Null keeps the card's "Bank SMS". */
  sourceLabel: string | null;
  /** The bank and account the signal names, for rule 6 (tracked accounts). Null when it names none. */
  bankId: string | null;
  accountLast4: string | null;
};

/** Whether the card can show: SMS receive permission, then "Display over other apps". */
export type CardAccess = 'unavailable' | 'needs-sms' | 'needs-overlay' | 'ready';
