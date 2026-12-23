// SPEC.md section 7, F1: one line per payment when bank SMS and bank email both tell of it. Pure.
import type { ReadSignal } from '@/types/signals';

import { repeatedAlerts } from '../same-alert';
import { samePayment } from '../signal-dedup';

type Kept = { signal: ReadSignal; sources: ReadSignal['source'][] };

const key = (s: ReadSignal) => ({ ...s, at: s.receivedAt });

/** Both name their account and it is not the same one: two payments, as the scan decides too (scan-planner.ts). */
const otherAccount = (a: ReadSignal, b: ReadSignal): boolean =>
  a.bankId !== null && a.accountLast4 !== null && b.bankId !== null && b.accountLast4 !== null && (a.bankId !== b.bankId || a.accountLast4 !== b.accountLast4);

const sameReference = (a: ReadSignal, b: ReadSignal): boolean => a.upiRef !== null && a.upiRef === b.upiRef;

/** The kept signal, with what it is missing taken from its pair. */
const filled = (kept: ReadSignal, pair: ReadSignal): ReadSignal => ({
  ...kept,
  payeeName: kept.payeeName ?? pair.payeeName,
  payeeUpiId: kept.payeeUpiId ?? pair.payeeUpiId,
  upiRef: kept.upiRef ?? pair.upiRef,
});

/**
 * Every payment once, in the order of `lists` (one list per source). A payment joins the oldest
 * same payment (`samePayment`) from an earlier list, one to one: equal references first, so a
 * payment near in time never takes another's pair, then the oldest first, so a later one never takes
 * the pair only an earlier one is near enough to. A bank alert read in two mailboxes counts once.
 */
export function mergePast(lists: readonly (readonly ReadSignal[])[]): ReadSignal[] {
  const kept: Kept[] = [];
  for (const list of lists) {
    const repeats = repeatedAlerts([...list], []);
    const once = list.filter((s) => !repeats.has(s.id));
    let open = [...once].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
    for (const byReference of [true, false]) {
      const left: ReadSignal[] = [];
      for (const signal of open) {
        const pair = kept
          .filter((k) => !k.sources.includes(signal.source) && samePayment(key(signal), key(k.signal)) && (byReference ? sameReference(signal, k.signal) : !otherAccount(signal, k.signal)))
          .sort((a, b) => a.signal.receivedAt.localeCompare(b.signal.receivedAt))[0];
        if (!pair) {
          left.push(signal);
          continue;
        }
        pair.signal = filled(pair.signal, signal);
        pair.sources.push(signal.source);
      }
      open = left;
    }
    const alone = new Set(open);
    kept.push(...once.filter((s) => alone.has(s)).map((signal) => ({ signal, sources: [signal.source] })));
  }
  return kept.map((k) => k.signal);
}
