// SPEC.md F3 and section 5, payments made outside bapp: a saved signal becomes a confirmed debit
// in a wallet. The scan and To review both add signals this way.
import { periodKeyOf } from '@/lib/period';
import type { Entry, Wallet } from '@/types/ledger';
import type { PaymentSignal } from '@/types/payments';

import type { Repositories, ServiceDeps } from './index';
import type { LedgerWrites } from './ledger-writes';
import { payeeNameKey } from './notification-parse';
import { signalVerification, strongerVerification } from './signal-dedup';

const byArrival = (a: PaymentSignal, b: PaymentSignal) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export class SignalAssigner {
  constructor(
    private readonly repos: Pick<Repositories, 'paymentSignals' | 'merchants'>,
    private readonly writes: LedgerWrites,
    private readonly deps: Pick<ServiceDeps, 'clock'>,
  ) {}

  /**
   * Writes the confirmed debit for `sms` in `wallet` and marks the signal assigned, in one step.
   * The signals linked to it (duplicate rule) give the stronger verification and any missing
   * reference or payee. With `learn`, remembers the payee for `wallet`; memory is a hint, so its
   * write failing keeps the entry and returns `learned: false`. Throws `SignalNotUnassignedError`
   * when the signal left To review, and `DuplicateUpiRefError` when its reference is on another entry.
   */
  async assign(sms: PaymentSignal, wallet: Wallet, learn: boolean): Promise<{ entry: Entry; learned: boolean }> {
    const now = this.deps.clock.now();
    const periodKey = periodKeyOf(sms.receivedAt);
    const { overspend } = await this.writes.checkSpend(wallet, sms.amount, periodKey);
    // Ticket 11: every signal linked to it, oldest first. A missing payee or reference comes from the oldest that has one.
    const linked = sms.pairedId ? (await this.repos.paymentSignals.listLinked([sms.id])).filter((s) => s.id !== sms.id).sort(byArrival) : [];
    const first = <K extends 'payeeUpiId' | 'payeeName' | 'upiRef'>(key: K) => sms[key] ?? linked.find((s) => s[key] !== null)?.[key] ?? null;
    const payeeUpiId = first('payeeUpiId');
    const payeeName = first('payeeName');
    const entry = await this.writes.assignSignal(sms.id, {
      walletId: wallet.id,
      status: 'confirmed',
      amount: sms.amount,
      periodKey,
      occurredAt: sms.receivedAt,
      resolvedAt: now,
      source: sms.source,
      // The signal's own source, unless a linked one is stronger. Equal bank signals keep the first: an SMS row
      // paired with an email stays sms; a notification row takes the oldest linked bank signal's source.
      verification: linked.reduce((v, s) => strongerVerification(v, signalVerification(s.source)), signalVerification(sms.source)),
      merchantUpiId: payeeUpiId,
      merchantName: payeeName,
      upiRef: first('upiRef'),
      smsId: sms.id,
      overspend,
    });
    return { entry, learned: learn && (await this.learn(payeeUpiId, payeeName, wallet.id, now)) };
  }

  /** Story 33: by payee UPI ID, else by normalised payee name. False when nothing was saved. */
  private async learn(payeeUpiId: string | null, payeeName: string | null, walletId: string, now: string): Promise<boolean> {
    const { merchants } = this.repos;
    const saved = () => true;
    const failed = () => false;
    if (payeeUpiId) return merchants.upsert({ upiId: payeeUpiId, walletId, lastName: payeeName ?? payeeUpiId }, now).then(saved, failed);
    const nameKey = payeeNameKey(payeeName);
    if (!nameKey || !payeeName) return false;
    return merchants.upsertName({ nameKey, walletId, lastName: payeeName }, now).then(saved, failed);
  }
}
