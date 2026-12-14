// .scratch/bank-email/spec.md, signal identity: the same bank alert read twice (in both connected
// mailboxes, or DBS's second email per transfer) is one signal. Pure. Runs before the duplicate
// rule (D14 pairing), which pairs signals from different sources.
import type { PaymentSignal } from '@/types/payments';

/** Without a reference, two copies of one alert print signal times at most 2 minutes apart (inclusive). */
export const SAME_ALERT_MS = 2 * 60_000;

/** The parts of a bank email signal the rule reads. */
export type AlertFields = Pick<PaymentSignal, 'id' | 'source' | 'amount' | 'upiRef' | 'bankId' | 'accountLast4' | 'mailboxId' | 'receivedAt'>;

/**
 * Two bank emails are the same alert when they have the same bank and UPI reference, or, when one
 * lacks a reference, the same account (both naming none counts as the same), amount and a signal
 * time within 2 minutes. Story 46: two emails in one mailbox that both lack a reference are two
 * real payments, so only one with and one without (DBS's second email) are the same alert there.
 */
export function sameAlert(a: AlertFields, b: AlertFields): boolean {
  if (a.source !== 'email' || b.source !== 'email' || a.id === b.id) return false;
  if (a.bankId === null || a.bankId !== b.bankId) return false;
  if (a.upiRef !== null && b.upiRef !== null) return a.upiRef === b.upiRef;
  if (a.upiRef === null && b.upiRef === null && a.mailboxId === b.mailboxId) return false;
  return a.amount === b.amount && a.accountLast4 === b.accountLast4 && Math.abs(Date.parse(a.receivedAt) - Date.parse(b.receivedAt)) <= SAME_ALERT_MS;
}

/**
 * Groups bank email signals into alerts. Each `known` signal (saved, so already counted as its own
 * payment) starts its own alert; known ones never merge, or a copy read again would find its alert
 * taken and count twice. Then `incoming`, those with a reference first, so the copy kept is the one
 * with the most details. Returns the incoming signals that repeat an alert already seen. A signal
 * joins an alert when it is the same alert as one member, carries no other reference, and the alert
 * holds no signal from the same mailbox that, like it, lacks a reference (that would be a second payment).
 */
export function repeatedAlerts(incoming: AlertFields[], known: AlertFields[]): Set<string> {
  const emails = (list: AlertFields[]) => list.filter((s) => s.source === 'email' && s.bankId !== null);
  const alerts: AlertFields[][] = emails(known).map((signal) => [signal]);
  const repeats = new Set<string>();
  const joins = (signal: AlertFields, alert: AlertFields[]) =>
    alert.some((m) => sameAlert(signal, m)) &&
    !alert.some((m) => m.upiRef !== null && signal.upiRef !== null && m.upiRef !== signal.upiRef) &&
    !(signal.upiRef === null && alert.some((m) => m.upiRef === null && m.mailboxId === signal.mailboxId));
  const place = (signal: AlertFields): boolean => {
    const alert = alerts.find((a) => joins(signal, a));
    if (alert) alert.push(signal);
    else alerts.push([signal]);
    return alert !== undefined;
  };
  const withRefFirst = [...emails(incoming)].sort((a, b) => Number(a.upiRef === null) - Number(b.upiRef === null));
  for (const signal of withRefFirst) if (place(signal)) repeats.add(signal.id);
  return repeats;
}
