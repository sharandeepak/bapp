import { LedgerError } from '@/services/ledger-service';

import { entryDetailView, entryTitle, money, type EntryDetailView } from './entry-view';
import { useAction } from './use-action';
import { useEntry } from './use-entries';
import { useServices } from './use-services';
import { useWalletList } from './use-wallets';

export type { EntryDetailView, VerifyLine } from './entry-view';

export type MoveTarget = { id: string; emoji: string; name: string; amount: number; noLimit: boolean; isOverspent: boolean };

/**
 * Entry detail sheet (SPEC.md F5, design `entry-pending`, `entry-confirmed`). `moveTargets` lists
 * the other active wallets for "Move to another wallet". Actions resolve undefined on failure,
 * with the error in their `state`.
 */
export function useEntryDetail(entryId: string) {
  const entry = useEntry(entryId);
  const wallets = useWalletList();
  const { ledger } = useServices();
  // The ledger writes resolve void; these resolve true, so a screen can tell success from failure.
  const cancel = useAction(async () => (await ledger.cancelPending(entryId), true as const));
  const markPaid = useAction(async () => (await ledger.markPaid(entryId), true as const));
  const refund = useAction(async () => (await ledger.markRefunded(entryId), true as const));
  const move = useAction(async (walletId: string) => (await ledger.moveToWallet(entryId, walletId), true as const));
  const remove = useAction(async () => (await ledger.deleteManual(entryId), true as const));
  const ready = entry.state.status === 'ready' ? entry.state.data : null;

  const state: { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; view: EntryDetailView } =
    entry.state.status === 'ready' ? { status: 'ready', view: entryDetailView(entry.state.data) } : entry.state;

  const moveTargets: MoveTarget[] =
    wallets.state.status === 'ready' && ready
      ? wallets.state.data
          .filter((w) => w.id !== ready.entry.walletId)
          .map((w) => ({ id: w.id, emoji: w.icon, name: w.name, amount: w.hasLimit ? w.available : w.spentThisPeriod, noLimit: !w.hasLimit, isOverspent: w.isOverspent }))
      : [];

  return {
    state,
    /** The entry was deleted or never existed: show a plain message, not a retry. */
    notFound: entry.state.status === 'error' && entry.state.error instanceof LedgerError && entry.state.error.code === 'not-found',
    retry: entry.retry,
    moveTargets,
    /** "Sharma Tea Stall · ₹200", under the move sheet's title. */
    moveSubtitle: ready ? `${entryTitle(ready.entry)} · ${money(ready.entry.amount)}` : '',
    cancel,
    markPaid,
    refund,
    move,
    remove,
  };
}
