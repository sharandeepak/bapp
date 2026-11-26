import { useEffect, useState } from 'react';

import type { Entry } from '@/types/ledger';
import type { BankSms } from '@/types/payments';

import { useServices } from './use-services';

export type ReviewState =
  | { status: 'loading' }
  | { status: 'ready'; items: BankSms[]; count: number }
  | { status: 'error'; error: Error };

/**
 * SPEC.md F3, To review: unassigned bank debits (newest first), the badge count, and the two
 * actions. Re-reads after any `review-changed`, including SMS saved by a background scan.
 * `assign` and `ignore` reject with a message the screen can show.
 */
export function useReview() {
  const { sms, events } = useServices();
  const [state, setState] = useState<ReviewState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const load = () =>
      sms
        .listUnassigned()
        .then((items) => active && setState({ status: 'ready', items, count: items.length }))
        .catch((error: Error) => active && setState({ status: 'error', error }));
    load();
    const unsubscribe = events.subscribe((event) => event.type === 'review-changed' && load());
    return () => {
      active = false;
      unsubscribe();
    };
  }, [sms, events, attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  /** Creates a confirmed debit with `verification: 'sms'` in the wallet. */
  const assign = (smsId: string, walletId: string): Promise<Entry> => sms.assign(smsId, walletId);
  const ignore = (smsId: string): Promise<void> => sms.ignore(smsId);

  return { state, assign, ignore, retry };
}
