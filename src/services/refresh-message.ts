// SPEC.md section 5, Refresh: the toast after a refresh that ends without an error.
import type { RefreshResult } from './mail-sync';

/**
 * "Up to date." when the refresh found nothing, else how many debits it confirmed, placed into
 * wallets or sent to To review. A paused refresh has its own warning toast, so it returns null.
 */
export function refreshMessage(result: Pick<RefreshResult, 'paused'> & { scan: { confirmed: readonly unknown[]; added: readonly unknown[]; unassigned: readonly unknown[] } }): string | null {
  if (result.paused) return null;
  const count = result.scan.confirmed.length + result.scan.added.length + result.scan.unassigned.length;
  if (count === 0) return 'Up to date.';
  return count === 1 ? '1 new payment found.' : `${count} new payments found.`;
}
