import type { Wallet } from '@/types/ledger';

export type WalletPatch = Partial<Omit<Wallet, 'id' | 'isSystem'>>;

/** Storage for wallets (SPEC.md section 3). Soft-deleted rows are never returned. */
export interface WalletsRepository {
  /** Ordered by `sortOrder`, then `id`. Archived wallets only when `includeArchived` is true. */
  list(options?: { includeArchived?: boolean }): Promise<Wallet[]>;
  get(id: string): Promise<Wallet | null>;
  /** Throws when the id exists. */
  insert(wallet: Wallet, now: string): Promise<void>;
  /** Inserts every wallet in one transaction (onboarding). Throws, and writes nothing, when any id exists. */
  insertMany(wallets: Wallet[], now: string): Promise<void>;
  /** Throws when the id is missing. */
  update(id: string, patch: WalletPatch, now: string): Promise<void>;
  /**
   * Sets `sortOrder` to each id's index in `ids`, in one transaction. Wallets not listed keep theirs.
   * Throws, and writes nothing, when an id is missing.
   */
  setOrder(ids: string[], now: string): Promise<void>;
}
