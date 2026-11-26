import type { Repositories, ServiceDeps } from './index';

/**
 * QR parse, wallet suggestion, merchant memory, start payment (pending hold), UPI hand-off, share QR.
 * SPEC.md sections 4 and 6, F2. Built in PR4.
 */
export class PaymentService {
  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {}
}
