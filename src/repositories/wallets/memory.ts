import type { Wallet } from '@/types/ledger';

import type { WalletPatch, WalletsRepository } from './index';

/** In-memory wallets for unit tests. Same rules as the SQLite version. */
export class MemoryWalletsRepository implements WalletsRepository {
  private readonly rows = new Map<string, Wallet>();

  async list(options?: { includeArchived?: boolean }): Promise<Wallet[]> {
    return [...this.rows.values()]
      .filter((w) => options?.includeArchived || w.archivedAt === null)
      .sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((w) => ({ ...w }));
  }

  async get(id: string): Promise<Wallet | null> {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }

  async insert(wallet: Wallet, now: string): Promise<void> {
    await this.insertMany([wallet], now);
  }

  async insertMany(wallets: Wallet[], _now: string): Promise<void> {
    const seen = new Set<string>();
    for (const wallet of wallets) {
      if (this.rows.has(wallet.id) || seen.has(wallet.id)) throw new Error(`Wallet ${wallet.id} already exists`);
      seen.add(wallet.id);
    }
    for (const wallet of wallets) this.rows.set(wallet.id, { ...wallet });
  }

  async update(id: string, patch: WalletPatch, _now: string): Promise<void> {
    const row = this.rows.get(id);
    if (!row) throw new Error(`Wallet ${id} not found`);
    this.rows.set(id, { ...row, ...patch });
  }

  async setOrder(ids: string[], _now: string): Promise<void> {
    const missing = ids.find((id) => !this.rows.has(id));
    if (missing) throw new Error(`Wallet ${missing} not found`);
    ids.forEach((id, sortOrder) => this.rows.set(id, { ...this.rows.get(id)!, sortOrder }));
  }
}
