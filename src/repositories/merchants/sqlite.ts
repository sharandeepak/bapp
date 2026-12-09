import { and, asc, eq, isNull } from 'drizzle-orm';

import { merchantMemory, merchantNames } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import type { MerchantMemory } from '@/types/payments';
import type { MerchantNameMemory } from '@/types/signals';

import type { MerchantsRepository } from './index';

export class SqliteMerchantsRepository implements MerchantsRepository {
  constructor(private readonly db: Db) {}

  async get(upiId: string): Promise<MerchantMemory | null> {
    const row = await this.db
      .select({ upiId: merchantMemory.upiId, walletId: merchantMemory.walletId, lastName: merchantMemory.lastName })
      .from(merchantMemory)
      .where(and(eq(merchantMemory.upiId, upiId.toLowerCase()), isNull(merchantMemory.deletedAt)))
      .get();
    return row ?? null;
  }

  /** One statement: insert, or replace the pick and revive a soft-deleted row. `created_at` is kept. */
  async upsert(memory: MerchantMemory, now: string): Promise<void> {
    const upiId = memory.upiId.toLowerCase();
    await this.db
      .insert(merchantMemory)
      .values({ upiId, walletId: memory.walletId, lastName: memory.lastName, createdAt: now, updatedAt: now, deletedAt: null })
      .onConflictDoUpdate({
        target: merchantMemory.upiId,
        set: { walletId: memory.walletId, lastName: memory.lastName, updatedAt: now, deletedAt: null },
      });
  }

  async list(): Promise<MerchantMemory[]> {
    return this.db
      .select({ upiId: merchantMemory.upiId, walletId: merchantMemory.walletId, lastName: merchantMemory.lastName })
      .from(merchantMemory)
      .where(isNull(merchantMemory.deletedAt))
      .orderBy(asc(merchantMemory.upiId))
      .all();
  }

  async getByName(nameKey: string): Promise<MerchantNameMemory | null> {
    const row = this.db
      .select({ nameKey: merchantNames.nameKey, walletId: merchantNames.walletId, lastName: merchantNames.lastName })
      .from(merchantNames)
      .where(and(eq(merchantNames.nameKey, nameKey), isNull(merchantNames.deletedAt)))
      .get();
    return row ?? null;
  }

  /** One statement, as `upsert`: insert, or replace the pick and revive a soft-deleted row. */
  async upsertName(memory: MerchantNameMemory, now: string): Promise<void> {
    await this.db
      .insert(merchantNames)
      .values({ ...memory, createdAt: now, updatedAt: now, deletedAt: null })
      .onConflictDoUpdate({
        target: merchantNames.nameKey,
        set: { walletId: memory.walletId, lastName: memory.lastName, updatedAt: now, deletedAt: null },
      });
  }

  async listNames(): Promise<MerchantNameMemory[]> {
    return this.db
      .select({ nameKey: merchantNames.nameKey, walletId: merchantNames.walletId, lastName: merchantNames.lastName })
      .from(merchantNames)
      .where(isNull(merchantNames.deletedAt))
      .orderBy(asc(merchantNames.nameKey))
      .all();
  }
}
