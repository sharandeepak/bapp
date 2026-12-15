// Tracked account types from SPEC.md sections 2 and 3 (`tracked_accounts`) and
// .scratch/bank-email/spec.md, tracked accounts.

/** tracked: its debits count. ignored: its debits are dropped. undecided: seen, not answered yet. */
export type TrackedAccountState = 'tracked' | 'ignored' | 'undecided';

/** A bank account named by its bank and last four digits. */
export type AccountKey = { bankId: string; last4: string };

/** A bank account bapp has seen in a signal. Syncs with wallets later. */
export type TrackedAccount = AccountKey & { state: TrackedAccountState; firstSeenAt: string };

/** What the tracked-account rule does with one signal. */
export type AccountVerdict = 'count' | 'drop' | 'hold' | 'review';
