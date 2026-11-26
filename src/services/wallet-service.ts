import type { Repositories, ServiceDeps } from './index';

/**
 * Wallet create, edit, archive, restore, reorder, and the "Other" system wallet.
 * SPEC.md F1, F7, section 8 (manage wallets). Built in PR3.
 */
export class WalletService {
  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {}
}
