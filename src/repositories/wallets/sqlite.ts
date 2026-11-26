import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import { wallets } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import type { CategoryTag, UnusedMoney, Wallet, WalletColorKey, WalletPeriod } from '@/types/ledger';

import type { WalletPatch, WalletsRepository } from './index';

type Row = typeof wallets.$inferSelect;

function toWallet(row: Row): Wallet {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    colorKey: row.colorKey as WalletColorKey,
    categoryTag: row.categoryTag as CategoryTag | null,
    monthlyAmount: row.monthlyAmount,
    unusedMoney: row.unusedMoney as UnusedMoney,
    period: row.period as WalletPeriod,
    isSystem: row.isSystem,
    sortOrder: row.sortOrder,
    archivedAt: row.archivedAt,
  };
}

const live = isNull(wallets.deletedAt);

/** Wallets in SQLite through Drizzle (SPEC.md section 3). Soft-deleted rows are never returned. */
export class SqliteWalletsRepository implements WalletsRepository {
  constructor(private readonly db: Db) {}

  async list(options?: { includeArchived?: boolean }): Promise<Wallet[]> {
    const where = options?.includeArchived ? live : and(live, isNull(wallets.archivedAt));
    const rows = this.db.select().from(wallets).where(where).orderBy(asc(wallets.sortOrder), asc(wallets.id)).all();
    return rows.map(toWallet);
  }

  async get(id: string): Promise<Wallet | null> {
    const row = this.db.select().from(wallets).where(and(eq(wallets.id, id), live)).get();
    return row ? toWallet(row) : null;
  }

  async insert(wallet: Wallet, now: string): Promise<void> {
    await this.insertMany([wallet], now);
  }

  async insertMany(list: Wallet[], now: string): Promise<void> {
    if (list.length === 0) return;
    this.db
      .insert(wallets)
      .values(list.map((w) => ({ ...w, createdAt: now, updatedAt: now })))
      .run();
  }

  async update(id: string, patch: WalletPatch, now: string): Promise<void> {
    this.db.transaction((tx) => {
      const found = tx.select({ id: wallets.id }).from(wallets).where(and(eq(wallets.id, id), live)).get();
      if (!found) throw new Error(`Wallet ${id} not found`);
      tx.update(wallets).set({ ...patch, updatedAt: now }).where(eq(wallets.id, id)).run();
    });
  }

  async setOrder(ids: string[], now: string): Promise<void> {
    if (ids.length === 0) return;
    this.db.transaction((tx) => {
      const found = tx.select({ id: wallets.id }).from(wallets).where(and(inArray(wallets.id, ids), live)).all();
      const known = new Set(found.map((r) => r.id));
      const missing = ids.find((id) => !known.has(id));
      if (missing) throw new Error(`Wallet ${missing} not found`);
      ids.forEach((id, sortOrder) => {
        tx.update(wallets).set({ sortOrder, updatedAt: now }).where(eq(wallets.id, id)).run();
      });
    });
  }
}
