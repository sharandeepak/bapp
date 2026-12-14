// SPEC.md section 5, payments made outside bapp: card choices and the state the card reads. Pure.
import { nextPeriodKey, periodKeyOf, periodStart } from '@/lib/period';
import type { Entry, EntryTotal, Wallet } from '@/types/ledger';
import type { CardChoice, CardRules, CardState, MerchantMemory } from '@/types/payments';
import type { ThemePreference } from '@/types/settings';
import type { MerchantNameMemory } from '@/types/signals';

import { balancesByWallet, spendCountsByWallet } from './balance';
import { BRAND_PREFIX_MIN, brandRules } from './categories';
import { UPI_APP_NAMES } from './payment-service';
import { SAME_PAYMENT_MS } from './signal-dedup';
import { MATCH_AFTER_MS, MATCH_BEFORE_MS } from './sms-match';

/** A choice with no shared reference belongs to an SMS that arrived within this of the card. */
export const CHOICE_MATCH_MS = 2 * 60_000;
/** A choice that matched nothing for this long is dropped. */
export const CHOICE_TTL_MS = 24 * 60 * 60_000;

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
};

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
 * memory or brand either, so a payment whose SMS does not fit is never counted twice (SPEC.md section 12).
 */
export function nearPendingPayment(pending: Entry[], smsAt: string): boolean {
  const at = Date.parse(smsAt);
  return pending.some((e) => {
    if (e.kind !== 'debit' || e.status !== 'pending') return false;
    const started = Date.parse(e.occurredAt);
    return started >= at - MATCH_AFTER_MS && started <= at + MATCH_BEFORE_MS;
  });
}

export type CardStateInput = {
  smsEnabled: boolean;
  notificationsEnabled: boolean;
  askNewMerchants: boolean;
  theme: ThemePreference;
  haptics: boolean;
  wallets: Wallet[];
  memories: MerchantMemory[];
  nameMemories: MerchantNameMemory[];
  pending: Entry[];
  /** Every entry total, all periods: `left` needs them all, `spent` and `rank` only this period's. */
  totals: EntryTotal[];
  now: string;
};

/**
 * What the card reads: which sources may open it, active wallets with amount left, spent and usage
 * rank, UPI ID memory, name memory and brand words to active wallets, pending debits, the theme,
 * when the period resets, and the rule numbers the card applies.
 */
export function buildCardState(input: CardStateInput): CardState {
  const period = periodKeyOf(input.now);
  const active = input.wallets.filter((w) => w.archivedAt === null).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const activeIds = new Set(active.map((w) => w.id));
  const balances = balancesByWallet(input.totals, period);
  const counts = spendCountsByWallet(input.totals, period);
  // `active` is in sort order and Array.sort is stable, so a tie keeps sort order.
  const byUse = [...active].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
  const rank = new Map(byUse.map((w, i) => [w.id, i]));
  const memory: Record<string, string> = {};
  for (const m of input.memories) if (activeIds.has(m.walletId)) memory[m.upiId.toLowerCase()] = m.walletId;
  const nameMemory: Record<string, string> = {};
  for (const m of input.nameMemories) if (activeIds.has(m.walletId)) nameMemory[m.nameKey] = m.walletId;
  return {
    enabled: input.smsEnabled,
    notificationsEnabled: input.notificationsEnabled,
    askNewMerchants: input.askNewMerchants,
    theme: input.theme,
    haptics: input.haptics,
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
    memory,
    nameMemory,
    brands: brandRules(input.wallets),
    holds: input.pending.filter((e) => e.kind === 'debit' && e.status === 'pending').map((e) => ({ amount: e.amount, startedAt: e.occurredAt })),
    rules: CARD_RULES,
  };
}
