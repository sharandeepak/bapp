import type { CardRequest } from '@/types/payments';

/**
 * The signal time of a card request in epoch milliseconds. Throws when it does not parse or is not
 * after the epoch: SmsInboxModule.kt rejects those too, and a card request without a time is a bug.
 */
export function cardRequestTimeMs(request: CardRequest): number {
  const ms = Date.parse(request.signalAt);
  if (!(ms > 0)) throw new Error(`Cannot open the wallet card: signal ${request.signalId} has no valid time (${request.signalAt})`);
  return ms;
}
