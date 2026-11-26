import type { Repositories, ServiceDeps } from './index';

/**
 * Export as JSON and reset app.
 * SPEC.md section 8 (Data). Built in PR7.
 */
export class DataService {
  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {}
}
