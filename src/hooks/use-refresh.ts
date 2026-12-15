import { useAction } from './use-action';
import { useServices } from './use-services';

export { refreshMessage } from '@/services/refresh-message';

/**
 * SPEC.md section 5, bank email: the Refresh button on Home and To review. Fetches every connected
 * mailbox once, then scans, so a bank email reaches its payment, a wallet or To review. Screens
 * re-read through `entries-changed` and `review-changed`. `run` resolves `undefined` on failure.
 */
export function useRefresh() {
  const { mailSync } = useServices();
  return useAction(() => mailSync.refresh());
}
