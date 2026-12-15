import type { WalletInput } from '@/types/ledger';
import type { UpiAppId } from '@/types/settings';

import { useAction } from './use-action';
import { onLedgerChange, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { WalletOverview, WalletUpdateResult, WalletView } from '@/services/wallet-service';

/**
 * Home: active wallets with balances, Low and Overspent flags, plus total left and total monthly.
 * `data`: `WalletOverview`. Re-reads after any wallet or entry write.
 */
export function useWalletOverview() {
  return useServiceQuery('overview', (s) => s.wallets.overview(), { events: onLedgerChange });
}

/** One wallet with its balance, for Wallet detail and Edit wallet. `data`: `WalletView`. */
export function useWallet(id: string) {
  return useServiceQuery(`wallet:${id}`, (s) => s.wallets.get(id), { events: onLedgerChange });
}

/** Wallet list for pickers and Manage wallets. Archived ones too when `includeArchived`. `data`: `WalletView[]`. */
export function useWalletList(options: { includeArchived?: boolean } = {}) {
  const includeArchived = options.includeArchived ?? false;
  return useServiceQuery(`wallets:${includeArchived}`, (s) => s.wallets.list({ includeArchived }), { events: onLedgerChange });
}

/**
 * Wallet writes for Manage wallets, New wallet and Edit wallet (SPEC.md F7, section 8). Each action
 * has its own `state` for a spinner or an error with retry. `update.run` resolves `{ appliesFrom }`,
 * the ISO time a new monthly amount starts ("Applies from 1 Jan"), or null when it did not change.
 */
export function useWalletActions() {
  const { wallets } = useServices();
  return {
    create: useAction((input: WalletInput) => wallets.create(input)),
    update: useAction((id: string, input: WalletInput) => wallets.update(id, input)),
    archive: useAction((id: string) => wallets.archive(id)),
    restore: useAction((id: string) => wallets.restore(id)),
    reorder: useAction((ids: string[]) => wallets.reorder(ids)),
  };
}

/**
 * SPEC.md F1 finish: creates the wallets and "Other", saves UPI apps, runs the first cycle and marks
 * onboarding done. `run` resolves the created wallets, or undefined on failure (see `state`).
 */
export function useCompleteOnboarding() {
  const { wallets } = useServices();
  return useAction((inputs: WalletInput[], upiApps: UpiAppId[]) => wallets.completeOnboarding(inputs, upiApps));
}
