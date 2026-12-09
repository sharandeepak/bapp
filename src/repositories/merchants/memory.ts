import type { MerchantMemory } from '@/types/payments';
import type { MerchantNameMemory } from '@/types/signals';

import type { MerchantsRepository } from './index';

export class MemoryMerchantsRepository implements MerchantsRepository {
  private readonly rows = new Map<string, MerchantMemory>();
  private readonly names = new Map<string, MerchantNameMemory>();

  async get(upiId: string): Promise<MerchantMemory | null> {
    const row = this.rows.get(upiId.toLowerCase());
    return row ? { ...row } : null;
  }

  async upsert(memory: MerchantMemory, _now: string): Promise<void> {
    const upiId = memory.upiId.toLowerCase();
    this.rows.set(upiId, { ...memory, upiId });
  }

  async list(): Promise<MerchantMemory[]> {
    return [...this.rows.values()].sort((a, b) => (a.upiId < b.upiId ? -1 : a.upiId > b.upiId ? 1 : 0)).map((m) => ({ ...m }));
  }

  async getByName(nameKey: string): Promise<MerchantNameMemory | null> {
    const row = this.names.get(nameKey);
    return row ? { ...row } : null;
  }

  async upsertName(memory: MerchantNameMemory, _now: string): Promise<void> {
    this.names.set(memory.nameKey, { ...memory });
  }

  async listNames(): Promise<MerchantNameMemory[]> {
    return [...this.names.values()].sort((a, b) => (a.nameKey < b.nameKey ? -1 : a.nameKey > b.nameKey ? 1 : 0)).map((m) => ({ ...m }));
  }
}
