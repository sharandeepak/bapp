import type { Repositories, ServiceDeps } from './index';

/**
 * SMS scan and match, 30-minute auto-confirm, To review assign and ignore, simulate on web.
 * SPEC.md section 5, F3. Built in PR5.
 */
export class SmsService {
  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {}
}
