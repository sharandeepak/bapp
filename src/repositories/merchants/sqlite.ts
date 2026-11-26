import { and, eq, isNull } from 'drizzle-orm';

import { merchantMemory } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import type { MerchantMemory } from '@/types/payments';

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
}
