import type { MerchantMemory } from '@/types/payments';

/** Merchant memory: the wallet last picked per merchant UPI ID (SPEC.md A5). Keys are lower-case. */
export interface MerchantsRepository {
  /** Case-insensitive lookup. */
  get(upiId: string): Promise<MerchantMemory | null>;
  /** Saves the pick under the lower-cased UPI ID, replacing any earlier pick. */
  upsert(memory: MerchantMemory, now: string): Promise<void>;
}
