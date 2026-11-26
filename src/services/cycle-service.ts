import type { Repositories, ServiceDeps } from './index';

/**
 * Runs `runCycle` on start and foreground and saves `lastCycleKey`.
 * SPEC.md section 2 (monthly cycle). Built in PR3.
 */
export class CycleService {
  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {}
}
