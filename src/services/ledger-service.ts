import type { Repositories, ServiceDeps } from './index';

/**
 * Balances, entry lists, add expense, cancel, refund, move, delete.
 * SPEC.md sections 2, 3 (entries query), F4, F5, F6. Built in PR3.
 */
export class LedgerService {
  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {}
}
