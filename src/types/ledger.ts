// Domain types from SPEC.md section 2. Money is integer paise, times are ISO 8601 UTC strings,
// keys are UUID strings made on the device.

/** Integer paise. ₹1 = 100. */
export type Paise = number;

/** Local calendar month, "2026-12". */
export type PeriodKey = string;

export type WalletColorKey = 'lavender' | 'apricot' | 'teal' | 'lime' | 'coral' | 'sky' | 'rose' | 'sand';
export const WALLET_COLOR_KEYS: readonly WalletColorKey[] = ['lavender', 'apricot', 'teal', 'lime', 'coral', 'sky', 'rose', 'sand'];

/** `travel` is shown as "Transport" (`CATEGORY_LABELS`). The stored value stays, so saved wallets need no change. */
export type CategoryTag = 'food' | 'groceries' | 'entertainment' | 'travel' | 'shopping' | 'bills' | 'health';
export const CATEGORY_TAGS: readonly CategoryTag[] = ['food', 'groceries', 'entertainment', 'travel', 'shopping', 'bills', 'health'];

export type UnusedMoney = 'expire' | 'carry';
export type WalletPeriod = 'monthly';

export type Wallet = {
  id: string;
  name: string;
  icon: string; // emoji for now
  colorKey: WalletColorKey;
  categoryTag: CategoryTag | null;
  monthlyAmount: Paise; // 0 for "Other"
  unusedMoney: UnusedMoney;
  period: WalletPeriod;
  isSystem: boolean; // true only for "Other"
  sortOrder: number;
  archivedAt: string | null;
};

/** Fields a person edits in onboarding and Edit wallet (SPEC.md F1, F7). */
export type WalletInput = Pick<Wallet, 'name' | 'icon' | 'colorKey' | 'categoryTag' | 'monthlyAmount' | 'unusedMoney'>;

export type EntryKind = 'credit' | 'expire' | 'debit' | 'adjust';
export type EntryStatus = 'pending' | 'confirmed' | 'cancelled';
/**
 * sms: matched a bank SMS. email: matched a bank email. notification: matched a UPI app
 * notification. auto: no signal within 30 min, confirmed anyway. manual: added or marked paid by
 * hand. Weakest to strongest: auto, manual, notification, then email and sms (equal: both come from
 * the bank). A later signal only ever raises it.
 */
export type Verification = 'sms' | 'email' | 'notification' | 'auto' | 'manual';
/**
 * sms, notification and email: an outside payment added from that signal. subscription: an expected
 * charge, written when no debit came within 3 days of a subscription's charge date.
 */
export type EntrySource = 'cycle' | 'qr' | 'manual' | 'sms' | 'notification' | 'email' | 'subscription';

/** The subscription charge an entry paid: the subscription and the charge date ("2026-12-16"). */
export type ChargeLink = { id: string; chargeOn: string };

export type Entry = {
  id: string;
  walletId: string;
  kind: EntryKind;
  status: EntryStatus;
  amount: Paise; // positive, except 'adjust' which is signed
  periodKey: PeriodKey;
  occurredAt: string;
  resolvedAt: string | null;
  source: EntrySource;
  verification: Verification | null;
  merchantUpiId: string | null;
  merchantName: string | null;
  merchantMcc: string | null;
  upiRef: string | null;
  smsId: string | null;
  note: string | null;
  overspend: boolean;
  /** Set only on a linked charge or an expected charge. */
  subscription?: ChargeLink | null;
};

/** SPEC.md section 3, wallet entries query. `in`: credit and positive adjust. `out`: debit, expire, negative adjust. */
export type EntryDirection = 'all' | 'in' | 'out';

export type EntryQuery = {
  /** Omit for every wallet (the Activity tab). */
  walletId?: string;
  direction: EntryDirection;
  /** Inclusive ISO 8601 UTC bounds on `occurredAt`. */
  from?: string;
  to?: string;
  limit: number;
  /** `nextCursor` from the previous page. */
  cursor?: string | null;
};

export type Page<T> = { items: T[]; nextCursor: string | null };

/** SPEC.md section 3: entry lists page at 50 rows. */
export const ENTRY_PAGE_SIZE = 50;

/** Sum of entry amounts grouped for balance maths. Repositories add numbers; services apply the balance rules. */
export type EntryTotal = {
  walletId: string;
  kind: EntryKind;
  status: EntryStatus;
  periodKey: PeriodKey;
  amount: Paise;
  count: number;
};
