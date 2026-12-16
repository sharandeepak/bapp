// .scratch/payment-signals/spec.md, duplicate rule: one payment, one entry, one card. Pure.
// SignalDedup.kt keeps a Kotlin copy for the card. It reads the window from the card's published
// state (CARD_RULES), and both run the rows of modules/sms-inbox/contract/card-rules.json.
import type { Entry, Verification } from '@/types/ledger';
import type { SignalOrigin } from '@/types/payments';
import type { SignalKey, SignalSource } from '@/types/signals';

/** Rule 2: with a reference missing, two signals of one payment arrive within 10 minutes (inclusive). */
export const SAME_PAYMENT_MS = 10 * 60_000;

/** A signal with its id, as the card and the scan see it. */
export type CardSignal = SignalKey & { id: string };
/**
 * A signal the card opened for, kept for `keepMs` (`cardedKeepMs` in outside-card.ts). `pairedWith`: the sources whose signal for the
 * same payment already joined it (ticket 11: one signal per source), so a third source still finds it.
 */
export type CardedSignal = CardSignal & { pairedWith: SignalSource[] };

const ms = (iso: string) => Date.parse(iso);

/**
 * Rules 1 to 3 for two signals from different sources: equal amounts; equal references when both
 * have one, else within 10 minutes; equal payee UPI IDs (case ignored) when both have one.
 * Rule 4 (one to one) is the caller's: see `pairFor`.
 */
export function samePayment(a: SignalKey, b: SignalKey): boolean {
  if (a.source === b.source || a.amount !== b.amount) return false;
  if (a.upiRef !== null && b.upiRef !== null) {
    if (a.upiRef !== b.upiRef) return false;
  } else if (Math.abs(ms(a.at) - ms(b.at)) > SAME_PAYMENT_MS) {
    return false;
  }
  if (a.payeeUpiId !== null && b.payeeUpiId !== null) return a.payeeUpiId.toLowerCase() === b.payeeUpiId.toLowerCase();
  return true;
}

const oldestFirst = (a: CardSignal, b: CardSignal) => ms(a.at) - ms(b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Rule 4: the oldest unpaired candidate from the other source that is the same payment as `signal`. */
export function pairFor<T extends CardSignal & { paired: boolean }>(signal: CardSignal, candidates: T[]): T | null {
  return [...candidates].sort(oldestFirst).find((c) => c.id !== signal.id && !c.paired && samePayment(signal, c)) ?? null;
}

const fresh = (recent: CardedSignal[], now: string, keepMs: number) => recent.filter((c) => ms(now) - ms(c.at) <= keepMs);

/** The carded signal `signal` joins: the oldest that is the same payment and has no signal from `signal`'s source yet. */
function cardedPartner(signal: CardSignal, recent: CardedSignal[]): CardedSignal | null {
  return pairFor(signal, recent.map((c) => ({ ...c, paired: c.pairedWith.includes(signal.source), carded: c })))?.carded ?? null;
}

/**
 * The native card's duplicate check: false when `signal` was carded already (same id), or is the
 * same payment as a signal carded within `keepMs` that no signal from `signal`'s source joined
 * yet. Every other card rule (access, pending bapp payment, tracked accounts) still applies on top.
 */
export function shouldOpenCard(signal: CardSignal, recentlyCarded: CardedSignal[], now: string, keepMs: number = SAME_PAYMENT_MS): boolean {
  const recent = fresh(recentlyCarded, now, keepMs);
  if (recent.some((c) => c.id === signal.id)) return false;
  return cardedPartner(signal, recent) === null;
}

/**
 * The list after `signal`: entries older than `keepMs` dropped; then a repeat id changes nothing,
 * a partner records `signal`'s source, or, when the card `opened`, the signal is added.
 */
export function recordCardDecision(signal: CardSignal, recentlyCarded: CardedSignal[], now: string, opened: boolean, keepMs: number = SAME_PAYMENT_MS): CardedSignal[] {
  const recent = fresh(recentlyCarded, now, keepMs);
  if (recent.some((c) => c.id === signal.id)) return recent;
  const partner = cardedPartner(signal, recent);
  if (partner) return recent.map((c) => (c.id === partner.id ? { ...c, pairedWith: [...c.pairedWith, signal.source] } : c));
  return opened ? [...recent, { ...signal, pairedWith: [] }] : recent;
}

/** A signal as `joinsSaved` sees it: its key and the account it names (tracked accounts). */
export type AccountSignal = CardSignal & Pick<SignalOrigin, 'bankId' | 'accountLast4'>;
/** A saved signal as `joinsSaved` sees it: its key, its account and the signal it is linked to. */
export type SavedSignal = AccountSignal & { pairedId: string | null };

/**
 * The scan will not count `signal` as a new payment, so it asks no card. Either a signal with its
 * id, or from its source with its reference, is saved already (a repeat). Or it is the same payment
 * (`samePayment`) as a saved signal whose payment takes it, as the scan's `partnerFor` decides: no
 * signal linked to that payment has `signal`'s source, or names another reference, payee UPI ID or
 * account (two signals naming different accounts are two payments). A payment with a link to a
 * signal not in `saved` takes none. `saved` holds the saved signals near it and every signal linked
 * to them.
 */
export function joinsSaved(signal: AccountSignal, saved: SavedSignal[]): boolean {
  if (saved.some((s) => s.id === signal.id || (s.source === signal.source && s.upiRef !== null && s.upiRef === signal.upiRef))) return true;
  const byId = new Map(saved.map((s) => [s.id, s]));
  const backLinks = new Map<string, string[]>();
  for (const s of saved) if (s.pairedId !== null) backLinks.set(s.pairedId, [...(backLinks.get(s.pairedId) ?? []), s.id]);
  /** One payment's saved signals, or null when a link names a signal not in `saved`. */
  const payment = (start: string): SavedSignal[] | null => {
    const found = new Map<string, SavedSignal>();
    const queue = [start];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      if (found.has(next)) continue;
      const s = byId.get(next);
      if (!s) return null;
      found.set(next, s);
      if (s.pairedId !== null) queue.push(s.pairedId);
      queue.push(...(backLinks.get(next) ?? []));
    }
    return [...found.values()];
  };
  const named = (s: AccountSignal) => s.bankId !== null && s.accountLast4 !== null;
  const conflicts = (s: SavedSignal) =>
    (named(signal) && named(s) && (s.bankId !== signal.bankId || s.accountLast4 !== signal.accountLast4)) ||
    (signal.upiRef !== null && s.upiRef !== null && signal.upiRef !== s.upiRef) ||
    (signal.payeeUpiId !== null && s.payeeUpiId !== null && signal.payeeUpiId.toLowerCase() !== s.payeeUpiId.toLowerCase());
  return saved.some((s) => samePayment(signal, s) && (payment(s.id)?.every((m) => m.source !== signal.source && !conflicts(m)) ?? false));
}

/**
 * A signal attaches to an entry added by hand (quick add or Add expense) when it arrived 0 to 10
 * minutes after it, for the same amount, with no reference or payee UPI ID conflict, and no signal
 * attached yet.
 */
export function attachesToManual(signal: SignalKey, entry: Entry): boolean {
  if (entry.kind !== 'debit' || entry.status !== 'confirmed' || entry.source !== 'manual' || entry.smsId !== null) return false;
  if (entry.amount !== signal.amount) return false;
  const gap = ms(signal.at) - ms(entry.occurredAt);
  if (gap < 0 || gap > SAME_PAYMENT_MS) return false;
  if (entry.upiRef !== null && signal.upiRef !== null && entry.upiRef !== signal.upiRef) return false;
  if (entry.merchantUpiId !== null && signal.payeeUpiId !== null) return entry.merchantUpiId.toLowerCase() === signal.payeeUpiId.toLowerCase();
  return true;
}

/** SPEC.md section 2, weakest first. `email` and `sms` are equal: both come from the bank. */
export const VERIFICATION_STRENGTH: Readonly<Record<Verification, number>> = { auto: 0, manual: 1, notification: 2, email: 3, sms: 3 };

/** The strongest verification there is: a bank SMS or a bank email. */
export const BANK_VERIFIED = VERIFICATION_STRENGTH.sms;

/** The stronger of the two: a later signal only ever raises verification. An equal one keeps the current. */
export function strongerVerification(current: Verification | null, signal: Verification): Verification {
  if (current === null) return signal;
  return VERIFICATION_STRENGTH[signal] > VERIFICATION_STRENGTH[current] ? signal : current;
}

export function signalVerification(source: SignalSource): Verification {
  return source;
}
