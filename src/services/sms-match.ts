// SPEC.md section 5, matching a pending payment, and the 30-minute auto-confirm. Pure functions.
import type { Entry, Verification } from '@/types/ledger';
import type { BankSms } from '@/types/payments';

import { strongerVerification } from './signal-dedup';

/** Rule 2: the SMS may arrive up to 1 minute before the payment started. */
export const MATCH_BEFORE_MS = 60_000;
/** Rule 2: and up to 30 minutes after. A pending payment with no match by then is auto-confirmed. */
export const MATCH_AFTER_MS = 30 * 60_000;

/** A parsed debit SMS as the matcher sees it. */
export type SmsDebit = Pick<BankSms, 'id' | 'receivedAt' | 'amount' | 'payeeUpiId' | 'payeeName' | 'upiRef'>;

export type SmsOutcome =
  /** Confirm this pending payment with `verification: 'sms'`. */
  | { smsId: string; kind: 'confirm'; entryId: string }
  /** Late SMS: upgrade this auto-confirmed payment to `verification: 'sms'`. */
  | { smsId: string; kind: 'upgrade'; entryId: string }
  /** No payment fits. Save for To review. */
  | { smsId: string; kind: 'unassigned' }
  /** Same SMS id or UPI reference seen before. Skip it. */
  | { smsId: string; kind: 'duplicate' };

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
/** Auto-confirmed, or a QR payment you marked as paid, with no bank SMS yet. Added-by-hand expenses never are. */
const isUpgradable = (e: Entry) =>
  e.kind === 'debit' &&
  e.status === 'confirmed' &&
  (e.verification === 'auto' || (e.verification === 'manual' && e.source === 'qr')) &&
  e.smsId === null &&
  e.upiRef === null;

/**
 * Decides what each new SMS does, oldest SMS first. Each SMS confirms at most one payment and each
 * payment takes at most one SMS. The oldest fitting pending payment wins; with none, the oldest fitting
 * auto-confirmed payment is upgraded (SPEC.md section 12, late SMS). `usedRefs` holds UPI references
 * already saved (rule 4); an SMS with one of them is a duplicate.
 */
export function matchSmsToHolds(
  smsList: SmsDebit[],
  holds: { pending: Entry[]; autoConfirmed: Entry[] },
  usedRefs: ReadonlySet<string>,
): SmsOutcome[] {
  const pending = holds.pending.filter(isHold).sort(oldestFirst);
  const upgradable = holds.autoConfirmed.filter(isUpgradable).sort(oldestFirst);
  const claimed = new Set<string>();
  const seenIds = new Set<string>();
  const seenRefs = new Set(usedRefs);
  const ordered = [...smsList].sort((a, b) => ms(a.receivedAt) - ms(b.receivedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return ordered.map((sms): SmsOutcome => {
    if (seenIds.has(sms.id) || (sms.upiRef !== null && seenRefs.has(sms.upiRef))) return { smsId: sms.id, kind: 'duplicate' };
    seenIds.add(sms.id);
    if (sms.upiRef !== null) seenRefs.add(sms.upiRef);

    const fits = (e: Entry) => !claimed.has(e.id) && fitsPayment(sms, e);
    const hold = pending.find(fits);
    if (hold) {
      claimed.add(hold.id);
      return { smsId: sms.id, kind: 'confirm', entryId: hold.id };
    }
    const late = upgradable.find(fits);
    if (late) {
      claimed.add(late.id);
      return { smsId: sms.id, kind: 'upgrade', entryId: late.id };
    }
    return { smsId: sms.id, kind: 'unassigned' };
  });
}

/** Pending debits started 30 minutes or more before `now`, oldest first. */
export function dueForAutoConfirm(pending: Entry[], now: string): Entry[] {
  const cutoff = ms(now) - MATCH_AFTER_MS;
  return pending.filter((e) => isHold(e) && ms(e.occurredAt) <= cutoff).sort(oldestFirst);
}

/**
 * A confirmed bapp payment (auto-confirmed, or a QR payment marked paid or confirmed by a
 * notification) that a signal with `verification` would raise, and whose reference does not
 * conflict with `upiRef`. Expenses added by hand attach by `attachesToManual` instead.
 */
export function upgradableBy(entry: Entry, verification: Verification, upiRef: string | null): boolean {
  if (entry.kind !== 'debit' || entry.status !== 'confirmed') return false;
  if (entry.verification !== 'auto' && entry.source !== 'qr') return false;
  if (entry.verification === null || strongerVerification(entry.verification, verification) === entry.verification) return false;
  return entry.upiRef === null || entry.upiRef === upiRef;
}
