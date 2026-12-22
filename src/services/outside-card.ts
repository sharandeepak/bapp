// SPEC.md section 5, payments made outside bapp: card choices and the state the card reads. Pure.
import { nextPeriodKey, periodKeyOf, periodStart } from '@/lib/period';
import type { TrackedAccount } from '@/types/accounts';
import type { Entry, EntryTotal, Wallet } from '@/types/ledger';
import type { CardChoice, CardHold, CardRules, CardState, SignalOrigin } from '@/types/payments';
import type { ThemePreference } from '@/types/settings';
import type { SignalKey, SignalSource } from '@/types/signals';

import { balancesByWallet, spendCountsByWallet } from './balance';
import { BANKS } from './banks';
import { BRAND_PREFIX_MIN, cardShops, COMPANY_WORDS } from './payee';
import { UPI_APP_NAMES } from './payment-service';
import { SAME_PAYMENT_MS, shouldOpenCard, type CardedSignal, type CardSignal } from './signal-dedup';
import { MATCH_AFTER_MS, MATCH_BEFORE_MS } from './sms-match';
import { accountVerdict } from './tracked-accounts';

/** A choice with no shared reference belongs to an SMS that arrived within this of the card. */
export const CHOICE_MATCH_MS = 2 * 60_000;
/** A choice that matched nothing for this long is dropped. */
export const CHOICE_TTL_MS = 24 * 60 * 60_000;
/**
 * Rule 5 (D18): a bank SMS or UPI notification opens the card only while its signal time is within
 * 10 minutes of now (inclusive).
 */
export const CARD_FRESH_MS = 10 * 60_000;
/**
 * Rule 5 for a bank email: within 24 hours. A fetch runs every 30 minutes by day, so most bank
 * emails are older than 10 minutes when bapp reads them; a day keeps a first sync of an old
 * mailbox from opening a card for each debit.
 */
export const EMAIL_CARD_FRESH_MS = 24 * 60 * 60_000;
/**
 * Rule 4 for a bank email: a bapp payment of the same amount that started up to 2 hours before it.
 * HDFC prints only the date, so the email's time is when the bank sent it, which can be well after
 * the payment.
 */
export const EMAIL_HOLD_BEFORE_MS = 2 * 60 * 60_000;

/**
 * The rule numbers the native card applies, published in its state so Kotlin keeps no copy. Each
 * comes from the rule that owns it. A pending payment hides the card when it started up to 30
 * minutes before the signal (`MATCH_AFTER_MS`: the signal came after it) or 1 minute after.
 */
export const CARD_RULES: CardRules = {
  samePaymentMs: SAME_PAYMENT_MS,
  holdBeforeMs: MATCH_AFTER_MS,
  holdAfterMs: MATCH_BEFORE_MS,
  brandPrefixMin: BRAND_PREFIX_MIN,
  companyWords: [...COMPANY_WORDS],
  appNames: UPI_APP_NAMES,
  freshMs: CARD_FRESH_MS,
  emailFreshMs: EMAIL_CARD_FRESH_MS,
  emailHoldBeforeMs: EMAIL_HOLD_BEFORE_MS,
};

/** Rule 5's window for a signal from `source`: a day for a bank email, 10 minutes for the rest. */
export function cardFreshMs(source: SignalSource, rules: Pick<CardRules, 'freshMs' | 'emailFreshMs'>): number {
  return source === 'email' ? rules.emailFreshMs : rules.freshMs;
}

/**
 * How long the card's duplicate list keeps a carded signal: the longest rule 5 window plus the
 * duplicate window, so a bank email read hours after its SMS opened a card still pairs with it.
 */
export function cardedKeepMs(rules: Pick<CardRules, 'freshMs' | 'emailFreshMs' | 'samePaymentMs'>): number {
  return Math.max(rules.freshMs, rules.emailFreshMs) + rules.samePaymentMs;
}

type SmsKey = { amount: number; upiRef: string | null; receivedAt: string };

const gap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b));

/** Equal amount, and the same UPI reference, or (when either has none) within 2 minutes. */
export function choiceMatches(choice: CardChoice, sms: SmsKey): boolean {
  if (choice.amount !== sms.amount) return false;
  if (choice.upiRef !== null && sms.upiRef !== null) return choice.upiRef === sms.upiRef;
  return gap(choice.receivedAt, sms.receivedAt) <= CHOICE_MATCH_MS;
}

/** The choice for `sms`: a reference match first, then the closest time, then the earlier decision. */
export function choiceForSms(choices: CardChoice[], sms: SmsKey): CardChoice | null {
  const rank = (c: CardChoice) => [c.upiRef !== null && c.upiRef === sms.upiRef ? 0 : 1, gap(c.receivedAt, sms.receivedAt), Date.parse(c.decidedAt)];
  const better = (a: CardChoice, b: CardChoice) => {
    const [ra, rb] = [rank(a), rank(b)];
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] < rb[i];
    return false;
  };
  let best: CardChoice | null = null;
  for (const choice of choices) {
    if (choiceMatches(choice, sms) && (best === null || better(choice, best))) best = choice;
  }
  return best;
}

/**
 * A choice the card made for this very signal: the same amount, and the same reference, or with
 * none on either, the same signal time (the card stores the signal time it opened for).
 */
export function isOwnChoice(choice: CardChoice, sms: SmsKey): boolean {
  if (choice.amount !== sms.amount || choice.upiRef !== sms.upiRef) return false;
  return choice.upiRef !== null || Date.parse(choice.receivedAt) === Date.parse(sms.receivedAt);
}

/** Older than 1 day. A choice dated after `now` (clock moved back) is kept. */
export function isStaleChoice(choice: CardChoice, now: string): boolean {
  return Date.parse(now) - Date.parse(choice.decidedAt) > CHOICE_TTL_MS;
}

/**
 * How long the published state lists a confirmed Pay flow payment: the longest rule 5 window plus
 * the email hold window, so a bank email read up to a day late still finds its payment.
 */
export function holdKeepMs(rules: Pick<CardRules, 'freshMs' | 'emailFreshMs' | 'emailHoldBeforeMs'>): number {
  return Math.max(rules.freshMs, rules.emailFreshMs) + rules.emailHoldBeforeMs;
}

const isPayFlowDebit = (e: Entry) => e.kind === 'debit' && e.status === 'confirmed' && e.source === 'qr';
const toHold = (e: Entry): CardHold => ({ amount: e.amount, startedAt: e.occurredAt, pending: e.status === 'pending', upiRef: e.upiRef, payeeUpiId: e.merchantUpiId });

/**
 * The payments made in bapp that rule 4 reads: every pending debit in `pending`, then the Pay flow
 * debits in `confirmed` (source `qr`, confirmed) that started at or after `since`, oldest first.
 */
export function bappHolds(pending: Entry[], confirmed: Entry[], since: string | null): CardHold[] {
  const from = since === null ? -Infinity : Date.parse(since);
  const paid = confirmed.filter((e) => isPayFlowDebit(e) && Date.parse(e.occurredAt) >= from).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
  return [...pending.filter((e) => e.kind === 'debit' && e.status === 'pending'), ...paid].map(toHold);
}

/** A signal as rule 4 sees it. */
export type HoldSignal = Pick<SignalKey, 'source' | 'amount' | 'upiRef' | 'payeeUpiId' | 'at'>;

const sameText = (a: string | null, b: string | null) => a === null || b === null || a.toLowerCase() === b.toLowerCase();

/**
 * Rule 4: `signal` may be a payment made in bapp, so it opens no card and the scan does not add it
 * by brand (SPEC.md section 12). Either:
 * - a pending payment, of any amount, started between `holdBeforeMs` (30 minutes) before and
 *   `holdAfterMs` (1 minute) after the signal; or
 * - a payment, pending or confirmed, of the same amount, whose reference and UPI ID do not differ
 *   from the signal's, and with the same reference, or started in that window (`emailHoldBeforeMs`,
 *   2 hours, before a bank email).
 */
export function nearHold(holds: CardHold[], signal: HoldSignal, rules: Pick<CardRules, 'holdBeforeMs' | 'holdAfterMs' | 'emailHoldBeforeMs'>): boolean {
  const at = Date.parse(signal.at);
  const within = (started: number, beforeMs: number) => started >= at - beforeMs && started <= at + rules.holdAfterMs;
  const sameBefore = signal.source === 'email' ? Math.max(rules.emailHoldBeforeMs, rules.holdBeforeMs) : rules.holdBeforeMs;
  return holds.some((h) => {
    const started = Date.parse(h.startedAt);
    if (h.pending && within(started, rules.holdBeforeMs)) return true;
    if (h.amount !== signal.amount || !sameText(h.upiRef, signal.upiRef) || !sameText(h.payeeUpiId, signal.payeeUpiId)) return false;
    return (h.upiRef !== null && signal.upiRef !== null) || within(started, sameBefore);
  });
}

/** A signal as the card decides on it: its key, id, and the bank and account it names. */
export type CardDecisionSignal = CardSignal & Pick<SignalOrigin, 'bankId' | 'accountLast4'>;

/** Why the card stays shut, or `open`. `carded`: the payment opened a card already (duplicate rule). */
export type CardVerdict = 'open' | 'source-off' | 'stale' | 'pending' | 'account' | 'carded';

/**
 * Rule 5: the signal time is at most `freshMs` before now and at most `aheadMs` after it, both
 * inclusive. A printed time a little ahead of the phone clock still counts; one more than 10
 * minutes ahead is a parse or clock fault and opens nothing, whatever the source's window.
 */
export function isFreshSignal(signalAt: string, now: string, freshMs: number = CARD_FRESH_MS, aheadMs: number = CARD_FRESH_MS): boolean {
  const age = Date.parse(now) - Date.parse(signalAt);
  return age <= freshMs && -age <= aheadMs;
}

/**
 * SPEC.md section 5, payments made outside bapp: the first card rule `signal` fails, or null.
 * In order: its source's setting (rule 1; a bank email's gate is its connected mailbox, so it has
 * none here), fresh (rule 5: a day for a bank email, 10 minutes for the rest), no pending bapp
 * payment near it (rule 4), its account counts (rule 6). Access and "Display over other apps" are
 * the native card's own.
 */
export function cardBlock(signal: CardDecisionSignal, state: CardState, now: string): Exclude<CardVerdict, 'open' | 'carded'> | null {
  if ((signal.source === 'sms' && !state.enabled) || (signal.source === 'notification' && !state.notificationsEnabled)) return 'source-off';
  if (!isFreshSignal(signal.at, now, cardFreshMs(signal.source, state.rules), state.rules.freshMs)) return 'stale';
  if (nearHold(state.holds, signal, state.rules)) return 'pending';
  if (accountVerdict(signal, state.accounts.list, state.accounts.picked) !== 'count') return 'account';
  return null;
}

/**
 * Whether `signal` opens the card, by the published `state`, the signals carded within
 * `cardedKeepMs` and `now`. PaymentCard.kt decides the same way (card-rules.json, cardDecision).
 */
export function cardDecision(signal: CardDecisionSignal, state: CardState, recent: CardedSignal[], now: string): CardVerdict {
  return cardBlock(signal, state, now) ?? (shouldOpenCard(signal, recent, now, cardedKeepMs(state.rules)) ? 'open' : 'carded');
}

/**
 * Whether the card's duplicate list keeps a signal with `verdict`: one that opened a card, and one
 * held back for a bapp payment (rule 4), so that payment's next signal pairs with it and asks
 * nothing once the payment is confirmed. `CardDecision.remembers` in Kotlin.
 */
export function cardRemembers(verdict: CardVerdict): boolean {
  return verdict === 'open' || verdict === 'pending';
}

/**
 * The card's header line: where the payment was seen ("Bank SMS" when the request names nowhere,
 * or only blanks), then its age: "just now" under a minute (or ahead of the clock), "3 min ago"
 * under an hour, else whole hours, "5 h ago" (a bank email can be up to a day old).
 */
export function cardHeader(sourceLabel: string | null, signalAt: string, now: string): string {
  const minutes = Math.floor((Date.parse(now) - Date.parse(signalAt)) / 60_000);
  const source = sourceLabel !== null && sourceLabel.trim() !== '' ? sourceLabel : 'Bank SMS';
  const age = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
  return `${source} · ${age}`;
}

/** Bank SMS header to bank id, for the card's copy of `parseSmsAccount`. */
export function smsBanks(): Record<string, string> {
  return Object.fromEntries(BANKS.flatMap((bank) => bank.smsHeaders.map((header) => [header, bank.id])));
}

export type CardStateInput = {
  smsEnabled: boolean;
  notificationsEnabled: boolean;
  theme: ThemePreference;
  wallets: Wallet[];
  pending: Entry[];
  /** Outgoing entries that started within `holdKeepMs`: the Pay flow payments among them are rule 4 holds. */
  recent: Entry[];
  /** Every entry total, all periods: `left` needs them all, `spent` and `rank` only this period's. */
  totals: EntryTotal[];
  /** Tracked accounts and whether the first pick is done (rule 6). */
  accounts: TrackedAccount[];
  picked: boolean;
  now: string;
};

/**
 * What the card reads: which sources may open it, active wallets with amount left, spent and usage
 * rank, the shop list with a wallet for each category, bapp payments for rule 4, tracked
 * accounts and the SMS headers of known banks, the theme, when the period resets, and the rule
 * numbers the card applies.
 */
export function buildCardState(input: CardStateInput): CardState {
  const period = periodKeyOf(input.now);
  const active = input.wallets.filter((w) => w.archivedAt === null).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const balances = balancesByWallet(input.totals, period);
  const counts = spendCountsByWallet(input.totals, period);
  // `active` is in sort order and Array.sort is stable, so a tie keeps sort order.
  const byUse = [...active].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
  const rank = new Map(byUse.map((w, i) => [w.id, i]));
  return {
    enabled: input.smsEnabled,
    notificationsEnabled: input.notificationsEnabled,
    theme: input.theme,
    resetsAt: periodStart(nextPeriodKey(period)),
    wallets: active.map((w) => ({
      id: w.id,
      name: w.name,
      icon: w.icon,
      accent: w.colorKey,
      left: balances.get(w.id)?.available ?? 0,
      limit: w.monthlyAmount,
      spent: balances.get(w.id)?.spentInPeriod ?? 0,
      rank: rank.get(w.id) ?? 0,
      isOther: w.isSystem,
    })),
    shops: cardShops(input.wallets),
    holds: bappHolds(input.pending, input.recent, new Date(Date.parse(input.now) - holdKeepMs(CARD_RULES)).toISOString()),
    accounts: { picked: input.picked, list: input.accounts.map((a) => ({ bankId: a.bankId, last4: a.last4, state: a.state })) },
    smsBanks: smsBanks(),
    rules: CARD_RULES,
  };
}
