// SPEC.md section 15, one charge makes one entry: finds the debit bapp already has for a charge, so
// an expected charge is not added next to it.
import { addDays, atTime } from '@/lib/days';
import { dayKeyOf } from '@/lib/period';
import type { Entry } from '@/types/ledger';
import type { LocalDate, Subscription } from '@/types/subscriptions';

/** Banks debit a few days around the charge date. */
export const CHARGE_WINDOW_DAYS = 3;
/** Tax and exchange rates move a charge a little. */
const PRICE_SLACK = 0.1;
/** The first word alone names a service only when it is this long ("youtube", not "sony"). */
const FIRST_WORD_MIN = 5;

const plain = (text: string | null) => (text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** ISO bounds of the days a charge's debit can fall on. */
export function chargeWindow(chargeOn: LocalDate): { from: string; to: string } {
  const from = atTime(addDays(chargeOn, -CHARGE_WINDOW_DAYS), '00:00');
  const after = atTime(addDays(chargeOn, CHARGE_WINDOW_DAYS + 1), '00:00');
  return { from, to: new Date(Date.parse(after) - 1).toISOString() };
}

/**
 * The debit that paid this charge, or null when none does or more than one could have. It is paid,
 * linked to no subscription, inside the window, and names the service: the full name within 10% of
 * the price, or the name's first word at the exact price. A wrong link hides a payment, so a weaker
 * match is no match.
 */
export function chargeDebit(subscription: Pick<Subscription, 'name' | 'price'>, chargeOn: LocalDate, debits: Entry[]): Entry | null {
  const name = plain(subscription.name);
  const firstWord = plain(subscription.name.trim().split(/\s+/)[0]);
  const names = (entry: Entry, word: string) => word !== '' && (plain(entry.merchantName).includes(word) || plain(entry.merchantUpiId).includes(word));
  const from = addDays(chargeOn, -CHARGE_WINDOW_DAYS);
  const to = addDays(chargeOn, CHARGE_WINDOW_DAYS);
  const found = debits.filter((e) => {
    const day = dayKeyOf(e.occurredAt);
    if (e.kind !== 'debit' || e.status !== 'confirmed' || e.source === 'subscription' || e.subscription || day < from || day > to) return false;
    if (names(e, name)) return Math.abs(e.amount - subscription.price) <= subscription.price * PRICE_SLACK;
    return firstWord.length >= FIRST_WORD_MIN && names(e, firstWord) && e.amount === subscription.price;
  });
  return found.length === 1 ? found[0] : null;
}
