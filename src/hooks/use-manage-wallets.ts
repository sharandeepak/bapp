import { useState } from 'react';

import { walletOrderAfterMove } from '@/services/wallet-setup';

import { useAction } from './use-action';
import { toError } from './use-service-query';
import { useServices } from './use-services';
import { useWalletList } from './use-wallets';

/**
 * Settings > Manage wallets (SPEC.md section 8): active wallets to reorder or archive, with "Other"
 * locked last. `data`: `WalletView[]`. Reorder fires the selection haptic, archive the heavy impact.
 * Each action resolves true when it saved; a failure stays in its `state` for the screen.
 */
export function useManageWallets() {
  const { state: loaded, retry } = useWalletList();
  const { wallets, haptics } = useServices();
  // The dropped order shows at once and stays until the reload agrees, or rolls back on a failed save.
  const [pending, setPending] = useState<string[] | null>(null);
  const state = loaded.status === 'ready' && pending ? { status: 'ready' as const, data: inOrder(loaded.data, pending) } : loaded;
  const reorder = useAction(async (ids: string[]) => {
    await wallets.reorder(ids);
    return true;
  });
  const archive = useAction(async (id: string) => {
    await wallets.archive(id);
    return true;
  });

  const move = async (id: string, toIndex: number) => {
    // A move while the last order is still saving is ignored: it would read as a failure and undo the first move.
    if (state.status !== 'ready' || reorder.isRunning()) return;
    const order = walletOrderAfterMove(state.data, id, toIndex);
    if (order.join() === state.data.map((w) => w.id).join()) return;
    void haptics.selection();
    setPending(order);
    if (!(await reorder.run(order))) {
      setPending(null);
      void haptics.notify('error');
    }
  };

  const archiveWallet = async (id: string): Promise<boolean> => {
    // A second tap while the first archive runs: the first tap's result closes the sheet.
    if (archive.isRunning()) return false;
    void haptics.impact('heavy');
    const ok = (await archive.run(id)) === true;
    if (!ok) void haptics.notify('error');
    return ok;
  };

  return {
    state,
    retry,
    move,
    archive: archiveWallet,
    reorderState: reorder.state,
    archiveState: archive.state,
    clearErrors: () => {
      reorder.reset();
      archive.reset();
    },
    /** Long-press on a grip (SPEC.md section 9: impact medium). */
    dragStart: () => void haptics.impact('medium'),
  };
}

/**
 * Settings > Archived: archived wallets with Restore. `restore` resolves `{ ok: true }`, or the
 * message to show (for example a name clash with an active wallet).
 */
export function useArchivedWallets() {
  const { state, retry } = useWalletList({ includeArchived: true });
  const { wallets, haptics } = useServices();

  const archived = state.status === 'ready' ? { status: 'ready' as const, data: state.data.filter((w) => w.archivedAt !== null) } : state;

  const restore = async (id: string): Promise<{ ok: true } | { ok: false; message: string }> => {
    try {
      await wallets.restore(id);
      void haptics.notify('success');
      return { ok: true };
    } catch (error) {
      void haptics.notify('error');
      return { ok: false, message: toError(error).message };
    }
  };

  return { state: archived, retry, restore };
}

/** `wallets` in `order`. When the ids differ (a wallet was added or archived elsewhere), the loaded order wins. */
function inOrder<W extends { id: string }>(wallets: W[], order: string[]): W[] {
  if (order.length !== wallets.length) return wallets;
  const byId = new Map(wallets.map((w) => [w.id, w]));
  const sorted = order.map((id) => byId.get(id));
  return sorted.every((w) => w !== undefined) ? (sorted as W[]) : wallets;
}
