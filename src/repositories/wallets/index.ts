import type { Wallet } from '@/types/ledger';

export type WalletPatch = Partial<Omit<Wallet, 'id' | 'isSystem'>>;

/** Storage for wallets (SPEC.md section 3). Soft-deleted rows are never returned. */
export interface WalletsRepository {
  /** Ordered by `sortOrder`, then `id`. Archived wallets only when `includeArchived` is true. */
  list(options?: { includeArchived?: boolean }): Promise<Wallet[]>;
  get(id: string): Promise<Wallet | null>;
  /** Throws when the id exists. */
  insert(wallet: Wallet, now: string): Promise<void>;
  /** Throws when the id is missing. */
  update(id: string, patch: WalletPatch, now: string): Promise<void>;
}
