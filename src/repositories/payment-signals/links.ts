// Ticket 11: a payment's signals, up to one per source, linked through `paired_id` either way.
import type { PaymentSignal } from '@/types/payments';

type Link = Pick<PaymentSignal, 'id' | 'source' | 'pairedId'>;

/**
 * `pair`'s integrity guard, shared by every implementation: `sms` may join the signals linked to
 * its partner only when every link resolves and none of them has `sms`'s source.
 */
export function assertJoins(sms: Link, linked: Link[]): void {
  const ids = new Set(linked.map((s) => s.id));
  if (linked.some((s) => s.pairedId !== null && !ids.has(s.pairedId))) throw new Error(`Signal ${sms.pairedId} is linked to a missing signal`);
  if (linked.some((s) => s.source === sms.source)) throw new Error(`Signal ${sms.pairedId} is already paired with a ${sms.source} signal`);
}
