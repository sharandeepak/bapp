// SPEC.md section 5: what one scan does with the payment signals it read. Pure.
// Architecture review "One Signal pipeline module": every matching rule runs here, once for all sources.
import type { AttachPatch, PaymentSignalPatch } from '@/repositories/payment-signals';
import type { AccountKey, AccountVerdict, TrackedAccount } from '@/types/accounts';
import type { Entry, EntryStatus, Wallet } from '@/types/ledger';
import type { PaymentSignal, CardChoice } from '@/types/payments';
import type { ReadSignal } from '@/types/signals';

import { isBetaEmail } from './bank-profiles';
import { bappHolds, CARD_RULES, choiceForSms, isOwnChoice, isStaleChoice, nearHold } from './outside-card';
import { suggest } from './payee';
import { attachesToManual, BANK_VERIFIED, pairFor, SAME_PAYMENT_MS, samePayment, signalVerification, strongerVerification, VERIFICATION_STRENGTH, type CardSignal } from './signal-dedup';
import { dueForAutoConfirm, fitsPayment, MATCH_AFTER_MS, MATCH_BEFORE_MS, upgradableBy } from './sms-match';
import { repeatedAlerts, type AlertFields } from './same-alert';
import { accountVerdict } from './tracked-accounts';

/** Everything one scan decides from. The scan service loads it; nothing here reads a repository. */
export type ScanInput = {
  now: string;
  /** What the signal readers returned, any order, repeats included. */
  signals: ReadSignal[];
  /** Saved signals a read one may repeat or pair with: see `scanWindows`. */
  saved: PaymentSignal[];
  /** The entries saved signals point at, as they are now. */
  entries: Entry[];
  /** Pending payments. */
  pending: Entry[];
  /** Confirmed debits a read signal may raise or join: see `scanWindows`. */
  confirmed: Entry[];
  /** Card choices waiting on the phone. */
  choices: CardChoice[];
  /** To review rows, newest first. Needed only when there are card choices. */
  waiting: PaymentSignal[];
  /** Active wallets. */
  wallets: Wallet[];
  /** Every bank account seen in a signal, and whether its debits count. */
  accounts: TrackedAccount[];
  /** You picked the accounts to track. Until then every account counts. */
  picked: boolean;
};

/** One write the scan service applies, in order. Its outcome steers the next decision. */
export type ScanWrite =
  /** Save a signal that touches no entry: `unassigned` for To review, `ignored`, or `held`. */
  | { kind: 'save'; signal: PaymentSignal }
  /** Save `signal` as `matched` and patch its entry, only while the entry still has `expected` status. */
  | { kind: 'match'; signal: PaymentSignal; patch: AttachPatch; expected: EntryStatus }
  /** Duplicate rule: save `signal` paired with its partner (patched with `partnerPatch`), and raise their entry while it is still `expected`. */
  | { kind: 'pair'; signal: PaymentSignal; partnerPatch: PaymentSignalPatch; entry: { id: string; patch: AttachPatch; expected: EntryStatus } | null }
  /** Add a saved signal to `wallet`, an active wallet from the input, as a confirmed debit. */
  | { kind: 'assign'; signal: PaymentSignal; wallet: Wallet }
  /** A saved To review signal you chose Not a spend for. */
  | { kind: 'ignore'; signalId: string }
  /** A pending payment with no signal after 30 minutes, confirmed while it is still pending. */
  | { kind: 'auto-confirm'; entryId: string; patch: { status: 'confirmed'; verification: 'auto'; resolvedAt: string } }
  /** Card choices used up, or matched nothing for a day: remove them from the phone. */
  | { kind: 'drop-choices'; ids: string[] }
  /** A signal named an account not seen before: save it as undecided, before the signal. */
  | { kind: 'note-account'; account: AccountKey };

export type WriteOutcome =
  | { kind: 'saved' }
  /** `assign` wrote `entry`. */
  | { kind: 'assigned'; entry: Entry }
  /** The signal was saved before, by id or UPI reference. Nothing was written. */
  | { kind: 'seen' }
  /** The entry's status changed since the scan read it. Nothing was written. `current` is the entry now. */
  | { kind: 'changed'; current: Entry | null }
  /** `assign` could not write: the signal left To review, or its reference is on another entry. */
  | { kind: 'failed' };

export type ScanSummary = {
  /** Pending payments confirmed by a signal. */
  confirmed: Entry[];
  /** Confirmed bapp payments a later signal raised. */
  upgraded: Entry[];
  /** Signals saved for To review. */
  unassigned: PaymentSignal[];
  /** Pending payments confirmed with `verification: 'auto'` after 30 minutes. */
  autoConfirmed: Entry[];
  /** Signals skipped because the id or UPI reference was seen before. */
  duplicates: number;
  /** Outside payments added to a wallet by a card choice or brand. */
  added: Entry[];
  /** Outside payments you chose Not a spend for. Saved as `ignored`. */
  skipped: PaymentSignal[];
  /** Entries a second signal for the same payment joined, with their new verification. */
  attached: Entry[];
  /** Signals from an undecided account, saved as `held` until you answer "Track its debits?". */
  held: PaymentSignal[];
  /** Signals from an ignored account, saved as `ignored`. */
  dropped: PaymentSignal[];
};

/** A time range, both ends inclusive. */
export type TimeWindow = { from: string; to: string };

const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();
const byArrival = (a: ReadSignal, b: ReadSignal) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * What the scan service loads around the fresh signals (`freshSignals`). `saved`: signals saved
 * within 10 minutes, which a fresh one may pair with (duplicate rule); signals with the same id or
 * reference come from `PaymentSignalsRepository.listSeen`. `confirmed`: debits that started between 30
 * minutes before the first signal (2 hours with a bank email: rule 4's email window) and 1 minute
 * after the last, which a late signal may raise or join. Null with no signals: a read of repeats
 * only loads neither.
 */
export function scanWindows(signals: ReadSignal[]): { saved: TimeWindow; confirmed: TimeWindow } | null {
  if (signals.length === 0) return null;
  const times = signals.map((s) => s.receivedAt).sort();
  const [first, last] = [times[0], times[times.length - 1]];
  return {
    saved: { from: shift(first, -SAME_PAYMENT_MS), to: shift(last, SAME_PAYMENT_MS) },
    confirmed: { from: shift(first, -(signals.some((s) => s.source === 'email') ? Math.max(MATCH_AFTER_MS, CARD_RULES.emailHoldBeforeMs) : MATCH_AFTER_MS)), to: shift(last, MATCH_BEFORE_MS) },
  };
}

/**
 * Read signals not saved before, oldest first. `seen` is what `PaymentSignalsRepository.listSeen` returns
 * for the read: saved signals with a read id or reference. A reference repeats within a source only
 * for the same message; across sources it pairs instead. A repeat inside the read counts once.
 * The scan service sizes its windows from these: a superset of `freshSignals`, which needs the saved
 * signals those windows load.
 */
export function unseenSignals(signals: ReadSignal[], seen: Pick<PaymentSignal, 'id' | 'source' | 'upiRef'>[]): ReadSignal[] {
  const refKey = (s: Pick<ReadSignal, 'source' | 'upiRef'>) => (s.upiRef === null ? null : `${s.source}:${s.upiRef}`);
  const seenIds = new Set(seen.map((s) => s.id));
  const usedRefs = new Set(seen.flatMap((s) => refKey(s) ?? []));
  const fresh: ReadSignal[] = [];
  for (const signal of [...signals].sort(byArrival)) {
    const ref = refKey(signal);
    if (seenIds.has(signal.id) || (ref !== null && usedRefs.has(ref))) continue;
    seenIds.add(signal.id);
    if (ref !== null) usedRefs.add(ref);
    fresh.push(signal);
  }
  return fresh;
}

/**
 * `unseenSignals`, less each bank email that repeats an alert seen in either mailbox
 * (`repeatedAlerts`), so it never reaches the duplicate rule as a second signal. `seen` is the
 * saved signals the planner loaded.
 */
export function freshSignals(signals: ReadSignal[], seen: AlertFields[]): ReadSignal[] {
  const fresh = unseenSignals(signals, seen);
  const repeats = repeatedAlerts(fresh, seen);
  return repeats.size === 0 ? fresh : fresh.filter((s) => !repeats.has(s.id));
}

/**
 * The scan as a list of writes, oldest signal first. Each write is yielded and the scan service
 * answers with its outcome, because a write can find the world changed (a payment cancelled while
 * the scan read, a reference already used) and the next decision depends on that.
 *
 * First, tracked accounts: a signal from an ignored account is saved `ignored` and one from an
 * undecided account `held`, linked to a saved signal from another source for the same payment.
 * Then per counting signal: a repeat (same id, or same source and reference) is skipped; the same payment as a
 * saved signal from another source pairs with it (duplicate rule); else it confirms a pending
 * payment, raises a confirmed bapp payment, or joins an expense added by hand; else it is an
 * outside payment: a card choice, then brand, then To review. Then card choices
 * apply to signals waiting in To review, and pending payments with no signal after 30 minutes are
 * auto-confirmed.
 */
export function* planScan(input: ScanInput): Steps<ScanSummary> {
  const claimed = new Set(dryRun(input).confirmed.map((e) => e.id));
  return yield* new ScanPlan(input, input.pending.filter((e) => !claimed.has(e.id))).run();
}

/**
 * SPEC.md section 5, new account found: Track places the held debits of that account. `signals` are
 * the held rows (and their held partners) as signal readers would return them; `saved` holds those
 * held rows with their links, and no signal pairs with one until it is placed. Each is placed as a
 * stale debit, oldest first: it confirms, raises or joins the bapp payment it belongs to, pairs with
 * a signal from another source, else goes to its brand's wallet, then To review. It never
 * takes a card choice. The first write for each replaces its held row.
 */
export function* planRelease(input: ScanInput): Steps<ScanSummary> {
  const release = { ...input, choices: [], waiting: [] };
  const claimed = new Set(drain(new ScanPlan(release, release.pending).release()).confirmed.map((e) => e.id));
  return yield* new ScanPlan(release, release.pending.filter((e) => !claimed.has(e.id))).release();
}

type Steps<T> = Generator<ScanWrite, T, WriteOutcome>;

/**
 * The pending payments this read confirms, by running the plan with every write succeeding. An
 * outside signal near any other pending payment is not added by brand (rule 4): its
 * payment may be that one. Which payments signals confirm never depends on placement, so one run
 * with no payment claimed gives the answer.
 */
function dryRun(input: ScanInput): ScanSummary {
  return drain(new ScanPlan(input, input.pending).run());
}

/** Runs a plan with every write succeeding. */
function drain(plan: Steps<ScanSummary>): ScanSummary {
  let step = plan.next();
  while (!step.done) {
    const write = step.value;
    step = plan.next(write.kind === 'assign' ? { kind: 'assigned', entry: dryEntry(write.signal, write.wallet.id) } : { kind: 'saved' });
  }
  return step.value;
}

const dryEntry = (signal: PaymentSignal, walletId: string): Entry => ({
  id: `dry-${signal.id}`, walletId, kind: 'debit', status: 'confirmed', amount: signal.amount, periodKey: '', occurredAt: signal.receivedAt, resolvedAt: null,
  source: signal.source, verification: signalVerification(signal.source), merchantUpiId: signal.payeeUpiId, merchantName: signal.payeeName, merchantMcc: null,
  upiRef: signal.upiRef, smsId: signal.id, note: null, overspend: false,
});

type Payee = Pick<PaymentSignal, 'payeeName' | 'payeeUpiId'>;

/**
 * The payee of `signal` without what a beta bank's email in the same payment (`linked`) may have
 * filled in, or null when that changes nothing. A saved row does not say where its payee came from,
 * so a name or UPI ID equal to the email's counts as the email's.
 */
function withoutBetaPayee(signal: ReadSignal, linked: PaymentSignal[]): Payee | null {
  const beta = linked.filter((s) => s.id !== signal.id && isBetaEmail(s));
  const own = <K extends keyof Payee>(key: K) => (beta.some((s) => s[key] === signal[key]) ? null : signal[key]);
  const payee = { payeeName: own('payeeName'), payeeUpiId: own('payeeUpiId') };
  return payee.payeeName === signal.payeeName && payee.payeeUpiId === signal.payeeUpiId ? null : payee;
}

const isBankVerified = (e: Entry) => e.verification !== null && VERIFICATION_STRENGTH[e.verification] >= BANK_VERIFIED;

const byOccurred = (a: Entry, b: Entry) => (a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const toKey = (s: Pick<PaymentSignal, 'id' | 'source' | 'amount' | 'upiRef' | 'payeeUpiId' | 'receivedAt'>): CardSignal => ({
  id: s.id, source: s.source, amount: s.amount, upiRef: s.upiRef, payeeUpiId: s.payeeUpiId, at: s.receivedAt,
});

/** One scan's state. Kept current as writes land, so a later signal sees what an earlier one did, as the next scan would. */
class ScanPlan {
  private readonly summary: ScanSummary = { confirmed: [], upgraded: [], unassigned: [], autoConfirmed: [], duplicates: 0, added: [], skipped: [], attached: [], held: [], dropped: [] };
  /** Pending payments, oldest first. */
  private pending: Entry[];
  /** Confirmed debits a signal may raise or join, oldest first. */
  private near: Entry[];
  /** Saved signals a read one may pair with, as they are now. */
  private readonly handled: Map<string, PaymentSignal>;
  /** Every entry the scan knows, as it is now. */
  private readonly entries: Map<string, Entry>;
  /** Card choices still free. */
  private free: CardChoice[];
  private readonly used = new Set<string>();
  /** Every account the scan knows, with accounts this scan noted as undecided. */
  private readonly accounts: TrackedAccount[];
  /**
   * Rule 4 for brand: pending payments this read confirms, and ones you marked paid while it read,
   * as the confirmed payments they become. Their late signals stay out of brand like any confirmed
   * Pay flow payment's.
   */
  private paid: Entry[];
  /**
   * `planRelease`: released signals not placed yet. Their held rows sit in `handled`, so a payment
   * keeps the signals they link to, but nothing pairs with them until each is placed.
   */
  private readonly unplaced = new Set<string>();
  /**
   * `planRelease`: released signals whose held row carries a beta bank email's payee, by id, with
   * the payee that is left without it (SPEC.md section 5, beta banks: only the signal's own payee
   * can name the shop).
   */
  private readonly ownPayees = new Map<string, Payee>();

  constructor(
    private readonly input: ScanInput,
    /** Pending payments no read signal confirms: rule 4 for brand. */
    private unclaimed: Entry[],
  ) {
    this.pending = input.pending.filter((e) => e.kind === 'debit' && e.status === 'pending').sort(byOccurred);
    // A bank-verified entry (SMS or email) can only be paired with, not raised.
    this.near = input.confirmed.filter((e) => e.kind === 'debit' && e.status === 'confirmed' && !isBankVerified(e)).sort(byOccurred);
    this.handled = new Map(input.saved.map((s) => [s.id, s]));
    this.entries = new Map([...input.pending, ...input.confirmed, ...input.entries].map((e) => [e.id, e]));
    this.free = [...input.choices];
    this.accounts = [...input.accounts];
    const unclaimedIds = new Set(unclaimed.map((e) => e.id));
    this.paid = input.pending.filter((e) => !unclaimedIds.has(e.id)).map((e) => ({ ...e, status: 'confirmed' }));
  }

  *run(): Steps<ScanSummary> {
    const { now, choices } = this.input;
    // Tracked accounts run before any other rule: held and dropped signals are saved first, so a
    // signal from another source for the same payment pairs with them even when it arrived earlier.
    const counting: { signal: ReadSignal; review: boolean }[] = [];
    for (const signal of this.fresh()) {
      const verdict = yield* this.verdict(signal);
      if (verdict === 'count' || verdict === 'review') {
        counting.push({ signal, review: verdict === 'review' });
        continue;
      }
      const saved = yield* this.setAside(signal, verdict);
      if (saved) this.handled.set(saved.id, saved);
    }
    for (const { signal, review } of counting) {
      const saved = yield* this.place(signal, review);
      if (saved) this.handled.set(saved.id, saved);
    }
    yield* this.applyToWaiting();
    const done = choices.filter((c) => this.used.has(c.id) || isStaleChoice(c, now)).map((c) => c.id);
    if (done.length > 0) yield { kind: 'drop-choices', ids: done };
    for (const hold of dueForAutoConfirm(this.pending, now)) {
      const patch = { status: 'confirmed', verification: 'auto', resolvedAt: now } as const;
      // Architecture review bug 1: a payment cancelled while the scan read stays cancelled.
      if ((yield { kind: 'auto-confirm', entryId: hold.id, patch }).kind === 'saved') this.summary.autoConfirmed.push({ ...hold, ...patch });
    }
    return this.summary;
  }

  /** `planRelease`: each released signal counts, oldest first. Nothing else runs. */
  *release(): Steps<ScanSummary> {
    const signals = [...this.input.signals].sort(byArrival);
    // Read from the held links before any write replaces them.
    const links = this.backLinks();
    for (const signal of signals) {
      this.unplaced.add(signal.id);
      const own = withoutBetaPayee(signal, this.linked(signal.id, links) ?? []);
      if (own) this.ownPayees.set(signal.id, own);
    }
    for (const signal of signals) {
      const saved = yield* this.place(signal, false);
      this.unplaced.delete(signal.id);
      if (saved) this.handled.set(saved.id, saved);
    }
    return this.summary;
  }

  /** Read signals not saved before, oldest first. Every other read signal is a duplicate. */
  private fresh(): ReadSignal[] {
    const fresh = freshSignals(this.input.signals, this.input.saved);
    this.summary.duplicates += this.input.signals.length - fresh.length;
    return fresh;
  }

  /**
   * SPEC.md section 5, tracked accounts, before any other rule. An account not seen before is noted
   * as undecided. A signal with no account and no single tracked account at its bank is `review`:
   * never placed by brand.
   */
  private *verdict(signal: ReadSignal): Steps<AccountVerdict> {
    const { bankId, accountLast4 } = signal;
    if (bankId !== null && accountLast4 !== null && !this.accounts.some((a) => a.bankId === bankId && a.last4 === accountLast4)) {
      yield { kind: 'note-account', account: { bankId, last4: accountLast4 } };
      this.accounts.push({ bankId, last4: accountLast4, state: 'undecided', firstSeenAt: this.input.now });
    }
    return accountVerdict(signal, this.accounts, this.input.picked);
  }

  /**
   * A signal from an ignored account is saved `ignored`, one from an undecided account `held`. Its
   * card choice is used up, so no other payment takes it. A saved signal from another source for
   * the same payment is linked to it, and leaves To review with it: it is not counted either. A
   * partner already placed keeps its entry.
   */
  private *setAside(signal: ReadSignal, verdict: 'drop' | 'hold'): Steps<PaymentSignal | null> {
    const status = verdict === 'drop' ? 'ignored' : 'held';
    const row: PaymentSignal = { ...signal, status, entryId: null, pairedId: null };
    this.take(row);
    const partner = this.partnerFor(row);
    const partnerPatch: PaymentSignalPatch = partner?.status === 'unassigned' ? { status } : {};
    const saved: PaymentSignal = partner ? { ...row, pairedId: partner.id } : row;
    const outcome = yield partner ? { kind: 'pair', signal: saved, partnerPatch, entry: null } : { kind: 'save', signal: saved };
    if (outcome.kind === 'seen') {
      this.summary.duplicates += 1;
      return null;
    }
    if (partner) this.handled.set(partner.id, { ...partner, ...partnerPatch, pairedId: partner.pairedId ?? row.id });
    (verdict === 'drop' ? this.summary.dropped : this.summary.held).push(saved);
    return saved;
  }

  /** One fresh signal that counts. `review`: no brand (`placeOutside` adds beta bank emails). Returns the row as saved, or null when it was a duplicate. */
  private *place(signal: ReadSignal, review: boolean): Steps<PaymentSignal | null> {
    const row: PaymentSignal = { ...signal, status: 'unassigned', entryId: null, pairedId: null };
    const key = toKey(row);
    const partner = this.partnerFor(row);
    if (partner) return yield* this.pair(row, partner);

    const verification = signalVerification(signal.source);
    // One signal per source and entry: an entry it already raised or joined is not raised again by the same source.
    const hold = this.pending.find((e) => fitsPayment(signal, e));
    const late = hold ? undefined : this.near.find((e) => upgradableBy(e, verification, signal.upiRef) && fitsPayment(signal, e));
    const manual = hold || late ? undefined : this.near.find((e) => attachesToManual(key, e));
    const entry = hold ?? late ?? manual;
    if (!entry) return yield* this.placeOutside(row, review);

    const patch: AttachPatch = hold
      ? { status: 'confirmed', verification, upiRef: signal.upiRef, smsId: signal.id, resolvedAt: this.input.now }
      : {
          verification: strongerVerification(entry.verification, verification),
          upiRef: entry.upiRef ?? signal.upiRef,
          merchantUpiId: entry.merchantUpiId ?? signal.payeeUpiId,
          smsId: entry.smsId ?? signal.id,
        };
    const saved: PaymentSignal = { ...row, status: 'matched', entryId: entry.id };
    const outcome = yield { kind: 'match', signal: saved, patch, expected: entry.status };
    if (outcome.kind === 'changed') {
      // You changed it while the scan read signals. Cancelled or refunded, it is not this signal's
      // payment any more. Marked as paid, the signal may still raise it (SPEC.md section 12).
      this.changed(entry.id, outcome.current);
      return yield* this.place(signal, review);
    }
    // A bapp payment or an expense you added wins over a card choice for the same signal; the choice is used up.
    this.take(row);
    if (outcome.kind === 'seen') {
      this.summary.duplicates += 1;
      return null;
    }
    const updated = { ...entry, ...patch };
    this.track(updated);
    if (hold) {
      this.pending = this.pending.filter((e) => e.id !== entry.id);
      this.summary.confirmed.push(updated);
    } else if (late) {
      this.summary.upgraded.push(updated);
    } else {
      this.summary.attached.push(updated);
    }
    return saved;
  }

  /**
   * Duplicate rule: `row` is the same payment as `partner`, a signal from another source. It is
   * saved `matched` and linked to the partner, fills the partner's missing reference and payee, and
   * raises the verification of the partner's entry while that entry is still confirmed. A partner
   * still in To review is placed now: by its card choice or this signal's, else by brand
   * with the merged details. With a beta bank's email among the payment's signals, only the
   * new signal's own payee can name the shop, and not when it is that email.
   */
  private *pair(row: PaymentSignal, partner: PaymentSignal): Steps<PaymentSignal | null> {
    // The partner may hold a payee an earlier beta email filled in, so its other signals count too.
    const withBeta = this.ownPayees.has(partner.id) || [row, partner, ...(this.linked(partner.id, this.backLinks()) ?? [])].some(isBetaEmail);
    const partnerPatch: PaymentSignalPatch = {};
    if (partner.upiRef === null && row.upiRef !== null) partnerPatch.upiRef = row.upiRef;
    if (partner.payeeUpiId === null && row.payeeUpiId !== null) partnerPatch.payeeUpiId = row.payeeUpiId;
    if (partner.payeeName === null && row.payeeName !== null) partnerPatch.payeeName = row.payeeName;
    // Only a partner still in To review needs a choice. The card opened for the partner, so its own
    // choice comes first. A placed partner takes none, so the next payment's choice stays free; a
    // choice the card made for this very signal is used up all the same, so it does not wait a day.
    const choice = partner.status === 'unassigned' ? (this.take(partner) ?? this.take(row)) : null;
    if (partner.status !== 'unassigned') this.takeOwn(row);

    // An entry the scan does not know is gone (you deleted the expense), so the signal links to none:
    // the repository refuses a link to a missing entry.
    let entry = partner.entryId ? (this.entries.get(partner.entryId) ?? null) : null;
    let paired: PaymentSignal;
    let entryPatch: AttachPatch | null;
    let outcome: WriteOutcome;
    for (;;) {
      paired = { ...row, status: 'matched', entryId: entry?.id ?? null, pairedId: partner.id };
      entryPatch =
        entry && entry.status === 'confirmed'
          ? {
              verification: strongerVerification(entry.verification, signalVerification(row.source)),
              upiRef: entry.upiRef ?? row.upiRef,
              merchantUpiId: entry.merchantUpiId ?? row.payeeUpiId,
              smsId: entry.smsId ?? row.id,
            }
          : null;
      outcome = yield { kind: 'pair', signal: paired, partnerPatch, entry: entry && entryPatch ? { id: entry.id, patch: entryPatch, expected: entry.status } : null };
      if (outcome.kind !== 'changed' || !entry) break;
      // Ticket 01 follow-up: refunded while the scan read, the entry keeps its verification.
      this.changed(entry.id, outcome.current);
      entry = outcome.current;
    }
    if (outcome.kind === 'seen') {
      this.summary.duplicates += 1;
      return null;
    }
    // A partner already paired keeps its link: the payment's signals stay linked either way.
    const merged: PaymentSignal = { ...partner, ...partnerPatch, pairedId: partner.pairedId ?? row.id };
    this.handled.set(partner.id, merged);
    if (entry && entryPatch) {
      const updated = { ...entry, ...entryPatch };
      this.track(updated);
      this.summary.attached.push(updated);
    }
    if (partner.status !== 'unassigned') return paired;

    if (choice && choice.walletId === null) {
      yield { kind: 'ignore', signalId: partner.id };
      const ignored: PaymentSignal = { ...merged, status: 'ignored' };
      this.handled.set(partner.id, ignored);
      this.summary.skipped.push(ignored);
      return paired;
    }
    const added = yield* this.placeSaved(merged, choice, this.unclaimed, isBetaEmail(row), withBeta ? this.ownPayee(row) : merged);
    if (!added) return paired;
    this.handled.set(partner.id, { ...merged, status: 'assigned', entryId: added.id });
    this.summary.added.push(added);
    return { ...paired, entryId: added.id };
  }

  /**
   * SPEC.md section 5, payments made outside bapp: a signal that matches no bapp payment. A card
   * choice, then brand, then To review. Brand is skipped while a bapp payment
   * near the signal is still pending (rule 4): that signal goes to To review, as in SPEC.md section 12.
   * It is skipped for a beta bank's email too: only you place it.
   */
  private *placeOutside(row: PaymentSignal, review: boolean): Steps<PaymentSignal | null> {
    const choice = this.take(row);
    if (choice && choice.walletId === null) {
      const ignored: PaymentSignal = { ...row, status: 'ignored' };
      if ((yield { kind: 'save', signal: ignored }).kind === 'seen') {
        this.summary.duplicates += 1;
        return null;
      }
      this.summary.skipped.push(ignored);
      return ignored;
    }
    if ((yield { kind: 'save', signal: row }).kind === 'seen') {
      this.summary.duplicates += 1;
      return null;
    }
    const entry = yield* this.placeSaved(row, choice, this.unclaimed, review || isBetaEmail(row), this.ownPayee(row));
    if (!entry) {
      this.summary.unassigned.push(row);
      return row;
    }
    this.summary.added.push(entry);
    return { ...row, status: 'assigned', entryId: entry.id };
  }

  /**
   * A saved signal: the card choice's wallet, else its brand's wallet (skipped when it may be a bapp
   * payment, rule 4, or with `review`: the account is unclear, or a beta bank's email), else it stays
   * in To review (null). `payee`: the signal whose payee names the shop.
   */
  private *placeSaved(row: PaymentSignal, choice: CardChoice | null, pending: Entry[], review: boolean, payee: Payee): Steps<Entry | null> {
    let wallet = choice?.walletId ? this.activeWallet(choice.walletId) : null;
    if (!wallet && !review && !nearHold(bappHolds(pending, [...this.input.confirmed, ...this.paid], null), { ...row, at: row.receivedAt }, CARD_RULES)) {
      // Only a shop known by name is added on its own. A guess waits in To review for a tap.
      const known = suggest({ name: payee.payeeName, upiId: payee.payeeUpiId, code: null }, this.input.wallets);
      wallet = known.confidence === 'sure' && known.walletId !== null ? this.activeWallet(known.walletId) : null;
    }
    return wallet ? yield* this.assign(row, wallet) : null;
  }

  /** SPEC.md section 12: a choice made after its signal was saved for To review. */
  private *applyToWaiting(): Steps<void> {
    for (const listed of this.input.waiting) {
      if (this.free.length === 0) return;
      const sms = this.handled.get(listed.id) ?? listed;
      if (sms.status !== 'unassigned') continue;
      const choice = this.take(sms);
      if (!choice) continue;
      if (choice.walletId === null) {
        yield { kind: 'ignore', signalId: sms.id };
        this.summary.skipped.push({ ...sms, status: 'ignored' });
        continue;
      }
      const wallet = this.activeWallet(choice.walletId);
      const entry = wallet ? yield* this.assign(sms, wallet) : null;
      if (entry) this.summary.added.push(entry);
    }
  }

  /** Null when the write failed: the signal then stays in To review. */
  private *assign(signal: PaymentSignal, wallet: Wallet): Steps<Entry | null> {
    const outcome = yield { kind: 'assign', signal, wallet };
    if (outcome.kind !== 'assigned') return null;
    const { entry } = outcome;
    this.entries.set(entry.id, entry);
    return entry;
  }

  /**
   * Duplicate rule with three sources: the saved signal `row` pairs with, oldest first, or null. A
   * payment takes one signal per source (rule 4), so a candidate is free while no signal linked to
   * it has `row`'s source, and no linked signal names another reference, payee UPI ID or account
   * (tracked accounts: two signals naming different accounts are two payments). A payment still in
   * To review links the new signal to its To review row, so the row is placed with the merged details.
   */
  private partnerFor(row: PaymentSignal): PaymentSignal | null {
    const key = toKey(row);
    // Rules 1 to 3 first: they are cheap, and only the few signals they leave need their payment's links.
    const same = [...this.handled.values()].filter((s) => !this.unplaced.has(s.id) && samePayment(key, toKey(s)));
    if (same.length === 0) return null;
    const named = (s: PaymentSignal) => s.bankId !== null && s.accountLast4 !== null;
    const conflicts = (s: PaymentSignal) =>
      (named(row) && named(s) && (s.bankId !== row.bankId || s.accountLast4 !== row.accountLast4)) ||
      (row.upiRef !== null && s.upiRef !== null && row.upiRef !== s.upiRef) ||
      (row.payeeUpiId !== null && s.payeeUpiId !== null && row.payeeUpiId.toLowerCase() !== s.payeeUpiId.toLowerCase());
    const links = this.backLinks();
    // `row`'s own held row (`planRelease`) is not a second signal of its source.
    const free = (s: PaymentSignal) => this.linked(s.id, links)?.every((m) => m.id === row.id || (m.source !== row.source && !conflicts(m))) ?? false;
    const match = pairFor(key, same.map((s) => ({ ...toKey(s), paired: !free(s), row: s })))?.row ?? null;
    if (!match) return null;
    return this.linked(match.id, links)?.find((s) => s.status === 'unassigned') ?? match;
  }

  /** Saved signal ids by the id their `pairedId` names: the links read the other way. */
  private backLinks(): Map<string, string[]> {
    const links = new Map<string, string[]>();
    for (const s of this.handled.values()) if (s.pairedId !== null) links.set(s.pairedId, [...(links.get(s.pairedId) ?? []), s.id]);
    return links;
  }

  /**
   * One payment's saved signals: `id` and every signal linked to it through `pairedId`, either way
   * (`links` from `backLinks`). Null when a link names a signal the scan did not load: that payment
   * takes no more signals.
   */
  private linked(id: string, links: Map<string, string[]>): PaymentSignal[] | null {
    const found = new Map<string, PaymentSignal>();
    const queue = [id];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      if (found.has(next)) continue;
      const signal = this.handled.get(next);
      if (!signal) return null;
      found.set(next, signal);
      if (signal.pairedId !== null) queue.push(signal.pairedId);
      queue.push(...(links.get(next) ?? []));
    }
    return [...found.values()];
  }

  /** Uses up a free choice the card made for `sms` itself (`isOwnChoice`), if there is one. */
  private takeOwn(sms: PaymentSignal): void {
    const own = this.free.find((c) => isOwnChoice(c, sms));
    if (own) {
      this.free = this.free.filter((c) => c.id !== own.id);
      this.used.add(own.id);
    }
  }

  /** The payee `row` names itself. */
  private ownPayee(row: PaymentSignal): Payee {
    return this.ownPayees.get(row.id) ?? row;
  }

  /**
   * Takes the best free choice for `sms`. A beta bank's email takes only one you made: it opens no
   * card, so a shop the card added by itself is another signal's.
   */
  private take(sms: PaymentSignal): CardChoice | null {
    const choice = choiceForSms(isBetaEmail(sms) ? this.free.filter((c) => c.by === 'user') : this.free, sms);
    if (choice) {
      this.free = this.free.filter((c) => c.id !== choice.id);
      this.used.add(choice.id);
    }
    return choice;
  }

  private activeWallet(id: string): Wallet | null {
    return this.input.wallets.find((w) => w.id === id && w.archivedAt === null) ?? null;
  }

  /** An entry whose status changed under the scan: no signal in this scan matches it as it was. */
  private changed(entryId: string, current: Entry | null): void {
    this.pending = this.pending.filter((e) => e.id !== entryId);
    this.near = this.near.filter((e) => e.id !== entryId);
    this.unclaimed = this.unclaimed.filter((e) => e.id !== entryId);
    this.paid = [...this.paid.filter((e) => e.id !== entryId), ...(current?.status === 'confirmed' ? [current] : [])];
    if (current) this.entries.set(current.id, current);
    else this.entries.delete(entryId);
    if (current?.status === 'confirmed') this.track(current);
  }

  /** The entry as it is now, in `near` (oldest first) and `entries`. */
  private track(entry: Entry): void {
    this.entries.set(entry.id, entry);
    this.near = [...this.near.filter((e) => e.id !== entry.id), entry].sort(byOccurred);
  }
}
