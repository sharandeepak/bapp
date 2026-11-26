// SPEC.md section 2: balance rules. Pure functions over repository totals.
import type { EntryTotal, Paise, PeriodKey } from '@/types/ledger';

export type WalletBalance = {
  /** credits - expires - debits (pending + confirmed) + adjusts. Cancelled entries never count. */
  available: Paise;
  /** Pending + confirmed debits in `periodKey`. */
  spentInPeriod: Paise;
  /** Pending debits, any period. */
  pending: Paise;
};

const EMPTY: WalletBalance = { available: 0, spentInPeriod: 0, pending: 0 };

/** Balance of one wallet from its totals. Totals for other wallets are ignored. */
export function walletBalance(totals: EntryTotal[], walletId: string, periodKey: PeriodKey): WalletBalance {
  return balancesByWallet(totals, periodKey).get(walletId) ?? { ...EMPTY };
}

/** Balance of every wallet that has totals. */
export function balancesByWallet(totals: EntryTotal[], periodKey: PeriodKey): Map<string, WalletBalance> {
  const result = new Map<string, WalletBalance>();
  for (const t of totals) {
    if (t.status === 'cancelled') continue;
    const b = result.get(t.walletId) ?? { ...EMPTY };
    switch (t.kind) {
      case 'credit':
        b.available += t.amount;
        break;
      case 'expire':
        b.available -= t.amount;
        break;
      case 'adjust':
        b.available += t.amount;
        break;
      case 'debit':
        b.available -= t.amount;
        if (t.periodKey === periodKey) b.spentInPeriod += t.amount;
        if (t.status === 'pending') b.pending += t.amount;
        break;
    }
    result.set(t.walletId, b);
  }
  return result;
}
