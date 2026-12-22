// SPEC.md section 15, one charge makes one entry: finds the debit bapp already has for a charge, so
// an expected charge is not added next to it.
import { addDays, atTime, daysBetween } from '@/lib/days';
import { dayKeyOf } from '@/lib/period';
import type { Entry } from '@/types/ledger';
import type { LocalDate, Subscription } from '@/types/subscriptions';

/** Banks debit a few days around the charge date. */
export const CHARGE_WINDOW_DAYS = 3;
/** Tax and exchange rates move a charge a little: up to a tenth of the price. */
const PRICE_PARTS = 10;
/** The first word alone names a service only when it is this long ("youtube", not "sony"). */
const FIRST_WORD_MIN = 5;

const plain = (text: string | null) => (text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** ISO bounds of the days a charge's debit can fall on. */
export function chargeWindow(chargeOn: LocalDate): { from: string; to: string } {
  const from = atTime(addDays(chargeOn, -CHARGE_WINDOW_DAYS), '00:00');
  const after = atTime(addDays(chargeOn, CHARGE_WINDOW_DAYS + 1), '00:00');
  return { from, to: new Date(Date.parse(after) - 1).toISOString() };
}

/** Who was paid. A UPI ID's handle names a bank or an app ("@airtel"), so it is left out. An expense added by hand has only its note. */
const payees = (entry: Entry) => [entry.merchantName, entry.merchantUpiId?.split('@')[0] ?? null, entry.source === 'manual' ? entry.note : null].map(plain);

/**
 * The debit that paid this charge, or null. It is paid, linked to no subscription, inside the
 * window, and names the service: the full name within 10% of the price, or the name's first word at
 * the exact price. A weaker match is no match. When more than one fits, the closest is taken, by
 * name, then price, then day: with none, an expected charge would be counted on top of them.
 */
export function chargeDebit(subscription: Pick<Subscription, 'name' | 'price'>, chargeOn: LocalDate, debits: Entry[]): Entry | null {
  const name = plain(subscription.name);
  const firstWord = plain(subscription.name.trim().split(/\s+/)[0]);
  const names = (entry: Entry, word: string) => word !== '' && payees(entry).some((payee) => payee.includes(word));
  const off = (entry: Entry) => Math.abs(entry.amount - subscription.price);
  const from = addDays(chargeOn, -CHARGE_WINDOW_DAYS);
  const to = addDays(chargeOn, CHARGE_WINDOW_DAYS);
  const fits = debits.flatMap((entry) => {
    const day = dayKeyOf(entry.occurredAt);
    if (entry.kind !== 'debit' || entry.status !== 'confirmed' || entry.source === 'subscription' || entry.subscription || day < from || day > to) return [];
    const full = names(entry, name);
    const near = full && off(entry) * PRICE_PARTS <= subscription.price;
    const exact = firstWord.length >= FIRST_WORD_MIN && names(entry, firstWord) && off(entry) === 0;
    return near || exact ? [{ entry, rank: [full ? 0 : 1, off(entry), Math.abs(daysBetween(chargeOn, day)), Date.parse(entry.occurredAt)] }] : [];
  });
  fits.sort((a, b) => a.rank.map((value, i) => value - b.rank[i]).find((diff) => diff !== 0) ?? (a.entry.id < b.entry.id ? -1 : 1));
  return fits[0]?.entry ?? null;
}
