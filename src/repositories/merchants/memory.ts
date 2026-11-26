import type { MerchantMemory } from '@/types/payments';

import type { MerchantsRepository } from './index';

export class MemoryMerchantsRepository implements MerchantsRepository {
  private readonly rows = new Map<string, MerchantMemory>();

  async get(upiId: string): Promise<MerchantMemory | null> {
    const row = this.rows.get(upiId.toLowerCase());
    return row ? { ...row } : null;
  }

  async upsert(memory: MerchantMemory, _now: string): Promise<void> {
    const upiId = memory.upiId.toLowerCase();
    this.rows.set(upiId, { ...memory, upiId });
  }
}
