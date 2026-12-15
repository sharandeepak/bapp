// SPEC.md section 5, payments made outside bapp: card choices and the state the card reads. Pure.
import { nextPeriodKey, periodKeyOf, periodStart } from '@/lib/period';
import type { TrackedAccount } from '@/types/accounts';
import type { Entry, EntryTotal, Wallet } from '@/types/ledger';
import type { CardChoice, CardRules, CardState, SignalOrigin } from '@/types/payments';
import type { ThemePreference } from '@/types/settings';
import type { SignalSource } from '@/types/signals';

import { balancesByWallet, spendCountsByWallet } from './balance';
import { BANKS } from './banks';
import { BRAND_PREFIX_MIN, brandRules } from './categories';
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
 * The rule numbers the native card applies, published in its state so Kotlin keeps no copy. Each
 * comes from the rule that owns it. A pending payment hides the card when it started up to 30
 * minutes before the signal (`MATCH_AFTER_MS`: the signal came after it) or 1 minute after.
 */
export const CARD_RULES: CardRules = {
  samePaymentMs: SAME_PAYMENT_MS,
  holdBeforeMs: MATCH_AFTER_MS,
  holdAfterMs: MATCH_BEFORE_MS,
  brandPrefixMin: BRAND_PREFIX_MIN,
  appNames: UPI_APP_NAMES,
  freshMs: CARD_FRESH_MS,
  emailFreshMs: EMAIL_CARD_FRESH_MS,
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

/** Older than 1 day. A choice dated after `now` (clock moved back) is kept. */
export function isStaleChoice(choice: CardChoice, now: string): boolean {
  return Date.parse(now) - Date.parse(choice.decidedAt) > CHOICE_TTL_MS;
}

/**
 * Rule 4: a bapp payment is pending that started between 30 minutes before and 1 minute after the
 * SMS, whatever its amount. The card stays hidden for such an SMS, and a scan does not add it by
 * brand either, so a payment whose SMS does not fit is never counted twice (SPEC.md section 12).
 */
export function nearPendingPayment(pending: Entry[], smsAt: string): boolean {
  const at = Date.parse(smsAt);
  return pending.some((e) => {
    if (e.kind !== 'debit' || e.status !== 'pending') return false;
    const started = Date.parse(e.occurredAt);
    return started >= at - MATCH_AFTER_MS && started <= at + MATCH_BEFORE_MS;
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
  const at = Date.parse(signal.at);
  if (state.holds.some((h) => Date.parse(h.startedAt) >= at - state.rules.holdBeforeMs && Date.parse(h.startedAt) <= at + state.rules.holdAfterMs)) return 'pending';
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
  /** Every entry total, all periods: `left` needs them all, `spent` and `rank` only this period's. */
  totals: EntryTotal[];
  /** Tracked accounts and whether the first pick is done (rule 6). */
  accounts: TrackedAccount[];
  picked: boolean;
  now: string;
};

/**
 * What the card reads: which sources may open it, active wallets with amount left, spent and usage
 * rank, brand words to active wallets, pending debits, tracked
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
    brands: brandRules(input.wallets),
    holds: input.pending.filter((e) => e.kind === 'debit' && e.status === 'pending').map((e) => ({ amount: e.amount, startedAt: e.occurredAt })),
    accounts: { picked: input.picked, list: input.accounts.map((a) => ({ bankId: a.bankId, last4: a.last4, state: a.state })) },
    smsBanks: smsBanks(),
    rules: CARD_RULES,
  };
}
