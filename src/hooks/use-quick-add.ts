import { useRef, useState } from 'react';

import { parseAmountInput } from '@/lib/money';
import type { Paise } from '@/types/ledger';

import { useAddExpense } from './use-entries';
import { useWalletList } from './use-wallets';

/** One wallet button: emoji, name and "₹640 left", or "₹340 spent" for a wallet with no monthly amount. */
export type QuickAddWallet = { id: string; emoji: string; name: string; amount: Paise; noLimit: boolean; isOverspent: boolean };

export type QuickAddPhase =
  | { name: 'editing' }
  /**
   * Not-enough sheet: "Not enough in Travel. You're ₹160 short." Cancel or Pay anyway.
   * `overspendBy` is how far below zero "Pay anyway" takes the wallet, from `ledger.addExpense`.
   */
  | { name: 'not-enough'; walletId: string; walletName: string; shortfall: Paise; overspendBy: Paise }
  | { name: 'added' };

export type QuickAddResult = 'invalid' | 'busy' | 'failed' | 'not-enough' | 'added';

/**
 * "Add payment" sheet (Quick add, from the Quick Settings tile or the app-icon shortcut): type an
 * amount, then tap a wallet to save. Saving writes a confirmed manual debit dated now through
 * `ledger.addExpense` (source and verification `manual`). A wallet with too little moves to the
 * not-enough phase; `payAnyway` then saves it as an overspend (SPEC.md F2, A6).
 */
export function useQuickAdd() {
  const wallets = useWalletList();
  const add = useAddExpense();
  const [amountText, setAmountText] = useState('');
  const [note, setNote] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [phase, setPhase] = useState<QuickAddPhase>({ name: 'editing' });
  // One write per tap: blocks a second wallet or "Pay anyway" tap before React re-renders.
  const inFlight = useRef(false);

  const list = wallets.state.status === 'ready' ? wallets.state.data : [];

  const changeAmount = (text: string) => {
    setAmountText(text);
    setAmountError(null);
    add.reset();
  };

  const save = async (walletId: string, payAnyway: boolean): Promise<QuickAddResult> => {
    if (inFlight.current) return 'busy';
    const amount = parseAmountInput(amountText);
    if (amount === null || amount <= 0) {
      setAmountError('Enter an amount');
      return 'invalid';
    }
    const wallet = list.find((w) => w.id === walletId);
    if (!wallet) return 'invalid';
    inFlight.current = true;
    try {
      const result = await add.run({ walletId, amount, note, payAnyway });
      if (!result) return 'failed';
      if (result.status === 'not-enough') {
        setPhase({ name: 'not-enough', walletId, walletName: wallet.name, shortfall: result.shortfall, overspendBy: result.overspendBy });
        return 'not-enough';
      }
      setPhase({ name: 'added' });
      return 'added';
    } finally {
      inFlight.current = false;
    }
  };

  return {
    wallets: { status: wallets.state.status, retry: wallets.retry },
    /** Active wallets in their sort order. */
    buttons: list.map(
      (w): QuickAddWallet => ({
        id: w.id,
        emoji: w.icon,
        name: w.name,
        amount: w.hasLimit ? w.available : w.spentThisPeriod,
        noLimit: !w.hasLimit,
        isOverspent: w.isOverspent,
      }),
    ),
    amountText,
    setAmountText: changeAmount,
    amountError,
    note,
    setNote,
    phase,
    /** Saves the payment to this wallet, or opens the not-enough phase. */
    save: (walletId: string) => save(walletId, false),
    /** Saves the payment from the not-enough phase as an overspend. */
    payAnyway: () => (phase.name === 'not-enough' ? save(phase.walletId, true) : Promise.resolve<QuickAddResult>('invalid')),
    /** Back to the form after the not-enough sheet is cancelled. */
    backToEditing: () => setPhase({ name: 'editing' }),
    saving: add.state.status === 'running',
    /** A save that failed, such as "Keep the note to 100 characters." Tap a wallet again to retry. */
    error: add.state.status === 'error' ? add.state.error.message : null,
  };
}
