import type { MerchantMemory } from '@/types/payments';
import type { MerchantNameMemory } from '@/types/signals';

/** Merchant memory: the wallet last picked per merchant UPI ID (SPEC.md A5). Keys are lower-case. */
export interface MerchantsRepository {
  /** Case-insensitive lookup. */
  get(upiId: string): Promise<MerchantMemory | null>;
  /** Saves the pick under the lower-cased UPI ID, replacing any earlier pick. */
  upsert(memory: MerchantMemory, now: string): Promise<void>;
  /** Every pick, sorted by UPI ID. The outside-payment card keeps a copy (SPEC.md section 5). */
  list(): Promise<MerchantMemory[]>;
  /**
   * Memory by payee name, for a signal with no payee UPI ID (.scratch/payment-signals/spec.md).
   * `nameKey` is already normalised by the caller; the lookup is exact.
   */
  getByName(nameKey: string): Promise<MerchantNameMemory | null>;
  /** Saves the pick under `nameKey`, replacing any earlier pick. */
  upsertName(memory: MerchantNameMemory, now: string): Promise<void>;
  /** Every name pick, sorted by `nameKey`. The outside-payment card keeps a copy (SPEC.md section 5). */
  listNames(): Promise<MerchantNameMemory[]>;
}
