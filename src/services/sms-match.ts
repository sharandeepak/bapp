// SPEC.md section 5, matching a pending payment, and the 30-minute auto-confirm. Pure rules the
// scan planner applies (scan-planner.ts).
import type { Entry, Verification } from '@/types/ledger';
import type { PaymentSignal } from '@/types/payments';

import { strongerVerification } from './signal-dedup';

/** Rule 2: the SMS may arrive up to 1 minute before the payment started. */
export const MATCH_BEFORE_MS = 60_000;
/** Rule 2: and up to 30 minutes after. A pending payment with no match by then is auto-confirmed. */
export const MATCH_AFTER_MS = 30 * 60_000;

/** A parsed signal as these rules see it. */
export type SmsDebit = Pick<PaymentSignal, 'id' | 'receivedAt' | 'amount' | 'payeeUpiId' | 'payeeName' | 'upiRef'>;

const ms = (iso: string) => Date.parse(iso);

const oldestFirst = (a: Entry, b: Entry) => ms(a.occurredAt) - ms(b.occurredAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Rules 1 to 3 for a debit entry: exact amount, arrival window, and the UPI ID when the SMS has one. */
export function fitsPayment(sms: SmsDebit, entry: Entry): boolean {
  if (entry.kind !== 'debit' || sms.amount !== entry.amount) return false;
  const gap = ms(sms.receivedAt) - ms(entry.occurredAt);
  if (gap < -MATCH_BEFORE_MS || gap > MATCH_AFTER_MS) return false;
  if (sms.payeeUpiId === null) return true;
  return entry.merchantUpiId !== null && sms.payeeUpiId.toLowerCase() === entry.merchantUpiId.toLowerCase();
}

const isHold = (e: Entry) => e.kind === 'debit' && e.status === 'pending';
/** Pending debits started 30 minutes or more before `now`, oldest first. */
export function dueForAutoConfirm(pending: Entry[], now: string): Entry[] {
  const cutoff = ms(now) - MATCH_AFTER_MS;
  return pending.filter((e) => isHold(e) && ms(e.occurredAt) <= cutoff).sort(oldestFirst);
}

/**
 * A confirmed bapp payment (auto-confirmed, or a QR payment marked paid or confirmed by a
 * notification) that a signal with `verification` would raise, and whose reference does not
 * conflict with `upiRef`. Expenses added by hand attach by `attachesToManual` instead. An expected
 * subscription charge is not one: its time is made up, so amount and time prove nothing. Catch-up
 * puts the debit in its place by name (SPEC.md section 15).
 */
export function upgradableBy(entry: Entry, verification: Verification, upiRef: string | null): boolean {
  if (entry.kind !== 'debit' || entry.status !== 'confirmed' || entry.source === 'subscription') return false;
  if (entry.verification !== 'auto' && entry.source !== 'qr') return false;
  if (entry.verification === null || strongerVerification(entry.verification, verification) === entry.verification) return false;
  return entry.upiRef === null || entry.upiRef === upiRef;
}
