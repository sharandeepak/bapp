import { useState } from 'react';

import { dayHeading, daysUpTo } from '@/lib/labels';
import { parseAmountInput } from '@/lib/money';
import { dayKeyOf } from '@/lib/period';
import type { WalletColorKey } from '@/types/ledger';

import { money } from './entry-view';
import { useAddExpense } from './use-entries';
import { useWalletList } from './use-wallets';

export type ExpenseWalletChip = { id: string; emoji: string; name: string; accent: WalletColorKey };

export type AddExpensePhase =
  | { name: 'editing' }
  /** SPEC.md F2 not-enough sheet: "Not enough in Food. You're ₹160 short." */
  | { name: 'not-enough'; title: string; line: string }
  | { name: 'added' };

/**
 * Add expense sheet (SPEC.md F6, design `add`): amount, wallet chips (preselected from a wallet
 * screen), note and a day from the 1st of this month to today. `submit` saves a confirmed manual
 * debit, or moves to the not-enough phase; `payAnyway` then saves it as an overspend (A6).
 * Service errors ("Keep the note to 100 characters.") land in `error`. A tap while a save runs
 * resolves with `busy` and writes nothing (architecture review bug 3: one tap, one entry).
 */
export function useAddExpenseForm(initialWalletId?: string) {
  const wallets = useWalletList();
  const add = useAddExpense();
  const today = dayKeyOf(new Date().toISOString());
  const [amountText, setAmountText] = useState('');
  const [pickedWalletId, setWalletId] = useState<string | undefined>(initialWalletId);
  const [note, setNote] = useState('');
  const [day, setDay] = useState(today);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [phase, setPhase] = useState<AddExpensePhase>({ name: 'editing' });

  const list = wallets.state.status === 'ready' ? wallets.state.data : [];
  // A wallet id that is not active (archived, or a bad route param) falls back to the first wallet.
  const walletId = list.some((w) => w.id === pickedWalletId) ? pickedWalletId : list[0]?.id;
  const wallet = list.find((w) => w.id === walletId);

  const changeAmount = (text: string) => {
    setAmountText(text);
    setAmountError(null);
    add.reset();
  };

  const save = async (payAnyway: boolean) => {
    // A second tap while the first save runs: the action ignores it, so report it as nothing happened.
    if (add.isRunning()) return 'busy' as const;
    const amount = parseAmountInput(amountText);
    if (amount === null || amount <= 0) {
      setAmountError('Enter an amount');
      return 'invalid' as const;
    }
    if (!walletId || !wallet) return 'invalid' as const;
    const result = await add.run({ walletId, amount, note, day, payAnyway });
    if (!result) return 'failed' as const;
    if (result.status === 'not-enough') {
      setPhase({ name: 'not-enough', title: `Not enough in ${wallet.name}`, line: `You're ${money(result.shortfall)} short.` });
      return 'not-enough' as const;
    }
    setPhase({ name: 'added' });
    return 'added' as const;
  };

  return {
    wallets: { status: wallets.state.status, retry: wallets.retry },
    chips: list.map((w): ExpenseWalletChip => ({ id: w.id, emoji: w.icon, name: w.name, accent: w.colorKey })),
    walletId,
    selectWallet: setWalletId,
    amountText,
    setAmountText: changeAmount,
    amountError,
    note,
    setNote,
    day,
    /** "Today", "Yesterday" or "24 Nov". */
    dayLabel: dayHeading(day, today),
    /** Days the expense may fall on, newest first. */
    days: daysUpTo(today)
      .reverse()
      .map((key) => ({ key, label: dayHeading(key, today) })),
    setDay,
    phase,
    /** Back to the form after the not-enough sheet is cancelled. */
    backToEditing: () => setPhase({ name: 'editing' }),
    saving: add.state.status === 'running',
    /** True from a tap until its save settles, before the screen re-renders. Check it before a tap's haptic. */
    isSaving: add.isRunning,
    error: add.state.status === 'error' ? add.state.error.message : null,
    submit: () => save(false),
    payAnyway: () => save(true),
  };
}
