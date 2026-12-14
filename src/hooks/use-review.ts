import type { Entry } from '@/types/ledger';
import type { PaymentSignal } from '@/types/payments';

import { onReviewChange, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

/**
 * SPEC.md F3, To review: unassigned bank debits (newest first) in `data`, and the two actions. The
 * badge count is `data.length`. Re-reads after any `review-changed`, including SMS saved by a
 * background scan. `assign` and `ignore` reject with a message the screen can show.
 */
export function useReview() {
  const { review } = useServices();
  const { state, retry } = useServiceQuery<PaymentSignal[]>('review', (s) => s.review.listUnassigned(), { events: onReviewChange });

  /** Creates a confirmed debit in the wallet, verified by the signal's source (`sms`, `email` or `notification`). */
  const assign = (smsId: string, walletId: string): Promise<Entry> => review.assign(smsId, walletId);
  const ignore = (smsId: string): Promise<void> => review.ignore(smsId);

  return { state, assign, ignore, retry };
}
