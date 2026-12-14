import type { AccountKey, TrackedAccount, TrackedAccountState } from '@/types/accounts';

/** One account's new state, for `setStates`. */
export type AccountStateChange = AccountKey & { state: TrackedAccountState };

/**
 * Tracked accounts (SPEC.md section 3, `tracked_accounts`): every bank account bapp has seen in a
 * signal, and whether its debits count. Keyed by bank id and last four. Syncs with wallets later.
 */
export interface TrackedAccountsRepository {
  /** Every account, sorted by bank id, then last four. */
  list(): Promise<TrackedAccount[]>;
  /** Saves each account not saved before as `undecided`, first seen `now`. A saved account keeps its state and first-seen time. One write. */
  noteSeen(accounts: AccountKey[], now: string): Promise<void>;
  /** Sets each account's state. One not saved before is saved, first seen `now`. One transaction. */
  setStates(changes: AccountStateChange[], now: string): Promise<void>;
  /** SPEC.md section 8, Reset app: deletes every account. One write. */
  clear(): Promise<void>;
}
