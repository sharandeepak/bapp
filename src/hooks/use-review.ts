import type { Entry } from '@/types/ledger';
import type { BankSms } from '@/types/payments';

import { onReviewChange, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

/**
 * SPEC.md F3, To review: unassigned bank debits (newest first) in `data`, and the two actions. The
 * badge count is `data.length`. Re-reads after any `review-changed`, including SMS saved by a
 * background scan. `assign` and `ignore` reject with a message the screen can show.
 */
export function useReview() {
  const { sms } = useServices();
  const { state, retry } = useServiceQuery<BankSms[]>('review', (s) => s.sms.listUnassigned(), { events: onReviewChange });

  /** Creates a confirmed debit with `verification: 'sms'` in the wallet. */
  const assign = (smsId: string, walletId: string): Promise<Entry> => sms.assign(smsId, walletId);
  const ignore = (smsId: string): Promise<void> => sms.ignore(smsId);

  return { state, assign, ignore, retry };
}
