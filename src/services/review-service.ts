// SPEC.md F3, To review: signals no wallet was found for, assigned or ignored by you.
import { SignalNotUnassignedError } from '@/repositories/payment-signals';
import type { Entry } from '@/types/ledger';
import type { PaymentSignal } from '@/types/payments';

import type { Repositories, ServiceDeps } from './index';
import { LedgerWrites } from './ledger-writes';
import { SignalAssigner } from './signal-assign';

export class SmsNotInReviewError extends Error {
  constructor(readonly smsId: string) {
    super('This bank SMS is no longer waiting for review.');
    this.name = 'SmsNotInReviewError';
  }
}

export class WalletUnavailableError extends Error {
  constructor(readonly walletId: string) {
    super('That wallet no longer exists or is archived. Pick another wallet.');
    this.name = 'WalletUnavailableError';
  }
}

export class ReviewService {
  private readonly assigner: SignalAssigner;

  constructor(
    private readonly repos: Repositories,
    private readonly deps: ServiceDeps,
  ) {
    this.assigner = new SignalAssigner(repos, new LedgerWrites(repos, deps), deps);
  }

  /** Unassigned signals, newest first. */
  listUnassigned(): Promise<PaymentSignal[]> {
    return this.repos.paymentSignals.listByStatus('unassigned');
  }

  /** Count for the To review tab badge. */
  async reviewCount(): Promise<number> {
    return (await this.listUnassigned()).length;
  }

  /**
   * Creates a confirmed debit in `walletId` and marks the signal assigned. Remembers the payee for
   * that wallet, so the next payment there is added on its own (SPEC.md section 5, payments made outside bapp).
   */
  async assign(smsId: string, walletId: string): Promise<Entry> {
    const sms = await this.unassigned(smsId);
    const wallet = await this.repos.wallets.get(walletId);
    if (!wallet || wallet.archivedAt !== null) throw new WalletUnavailableError(walletId);
    let entry: Entry;
    try {
      ({ entry } = await this.assigner.assign(sms, wallet, true));
    } catch (error) {
      // A scan placed it between the read and the write.
      if (error instanceof SignalNotUnassignedError) throw new SmsNotInReviewError(smsId);
      throw error;
    }
    this.deps.events.emit({ type: 'entries-changed', walletIds: [walletId] });
    this.deps.events.emit({ type: 'review-changed' });
    return entry;
  }

  /** Removes the signal from To review without creating an entry. */
  async ignore(smsId: string): Promise<void> {
    await this.unassigned(smsId);
    await this.repos.paymentSignals.update(smsId, { status: 'ignored' }, this.deps.clock.now());
    this.deps.events.emit({ type: 'review-changed' });
  }

  private async unassigned(smsId: string): Promise<PaymentSignal> {
    const sms = await this.repos.paymentSignals.get(smsId);
    if (!sms || sms.status !== 'unassigned') throw new SmsNotInReviewError(smsId);
    return sms;
  }
}
