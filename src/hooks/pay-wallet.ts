// Pay screen rules, kept free of React so they run in case tables: which wallet is selected, which
// tiles show, what each tile says, what the typed amount means, what is still missing, and one hold per screen.
import { formatINR, parseAmountInput, UPI_LIMIT } from '@/lib/money';
import { QR_ERROR_MESSAGES, type StartPaymentResult, type WalletQuote } from '@/services/payment-service';
import type { Paise } from '@/types/ledger';

import type { QueryState } from './use-service-query';

export type PayWalletInput = {
  /** Active wallets from the latest read. Empty while loading. */
  walletIds: readonly string[];
  /** The wallet the person tapped, or null before any tap. */
  pickedId: string | null;
  /** The suggestion from the first read, kept so a later re-read does not move the selection. */
  preselectedId: string | null;
  /** The suggestion from the latest read (SPEC.md section 6). */
  suggestedId: string | null;
};

export type PayWalletSelection = {
  walletId: string | null;
  /** True when the selection is the latest suggestion: the screen says "Suggested for this shop". */
  suggested: boolean;
};

/**
 * SPEC.md section 4 step 3 and section 6: the suggestion is preselected and the person may pick
 * another wallet. A tapped wallet wins while it is still active. Otherwise the first suggestion
 * stays selected while it is still active, so a balance re-read (a hold, an SMS) never moves the
 * wallet the not-enough sheet named. When that wallet was archived, the latest suggestion takes over.
 */
export function selectPayWallet({ walletIds, pickedId, preselectedId, suggestedId }: PayWalletInput): PayWalletSelection {
  const isActive = (id: string | null): id is string => id !== null && walletIds.includes(id);
  const walletId = isActive(pickedId) ? pickedId : isActive(preselectedId) ? preselectedId : isActive(suggestedId) ? suggestedId : null;
  return { walletId, suggested: walletId !== null && walletId === suggestedId };
}

const MAX_TILES = 6;

/**
 * SPEC.md section 4 step 3: up to six tiles in the person's own sort order, so a wallet is always in
 * the same place. With more wallets the sixth tile is "All wallets" and `more` counts the ones it
 * hides. A selected wallet that would be hidden takes the fifth tile, so the selection is always seen.
 */
export function visibleWallets(ids: readonly string[], selectedId: string | null): { shown: string[]; more: number } {
  if (ids.length <= MAX_TILES) return { shown: [...ids], more: 0 };
  const shown = ids.slice(0, MAX_TILES - 1);
  if (selectedId !== null && ids.includes(selectedId) && !shown.includes(selectedId)) shown[shown.length - 1] = selectedId;
  return { shown, more: ids.length - shown.length };
}

export type WalletLine = { text: string; /** Danger ink: the wallet cannot cover the payment, or is already overspent. */ isShort: boolean };

/** The line under a wallet's name: "₹640 left", "₹440 left after", "₹80 short", "₹60 over" or "No limit". */
export function walletLine(quote: WalletQuote): WalletLine {
  switch (quote.kind) {
    case 'no-limit':
      return { text: 'No limit', isShort: false };
    case 'left':
      return { text: `${formatINR(quote.amount)} left`, isShort: false };
    case 'left-after':
      return { text: `${formatINR(quote.amount)} left after`, isShort: false };
    case 'over':
      return { text: `${formatINR(quote.amount)} over`, isShort: true };
    case 'short':
      return { text: `${formatINR(quote.amount)} short`, isShort: true };
  }
}

export type PayAmount = {
  /** Paise, or null while nothing payable is typed. */
  value: Paise | null;
  /** "Amount above UPI limit", or null. */
  error: string | null;
};

/** Reads keypad text. "200." is ₹200 while the decimals are still to come, and ₹0 is not an amount yet. */
export function readPayAmount(text: string): PayAmount {
  const value = parseAmountInput(text.replace(/\.$/, '')) || null;
  return { value, error: value !== null && value > UPI_LIMIT ? QR_ERROR_MESSAGES.over_limit : null };
}

export type PayField = 'amount' | 'wallet';

/** What Pay still needs, amount first, or null when it can start. A short wallet may still pay: the not-enough sheet decides. */
export function missingField(amount: PayAmount, walletId: string | null): PayField | null {
  if (amount.value === null || amount.error !== null) return 'amount';
  return walletId === null ? 'wallet' : null;
}

/**
 * SPEC.md section 4 step 4: one hold per Pay screen. `run` is ignored (null) while a hold is being
 * written and for good once it exists, so a tap that lands before the screen re-renders never makes a
 * second one. "Not enough" and a failed write saved nothing, so they open the gate again.
 * `isLocked` also freezes the amount, wallet, note and app, so the overlay names what was held.
 */
export function createHoldGate() {
  let locked = false;
  return {
    isLocked: () => locked,
    async run(hold: () => Promise<StartPaymentResult>): Promise<StartPaymentResult | null> {
      if (locked) return null;
      locked = true;
      let held = false;
      try {
        const result = await hold();
        held = result.status === 'held';
        return result;
      } finally {
        locked = held;
      }
    },
  };
}

/**
 * What the screen shows once Pay was tapped: the read the person paid from. The hold itself triggers
 * a re-read, whose balances already have the amount taken off, so the tiles would take it off twice.
 * A re-read that fails must not replace the opening overlay with an error either.
 */
export function shownRead<T>(latest: QueryState<T>, paidFrom: T | null): QueryState<T> {
  return paidFrom === null ? latest : { status: 'ready', data: paidFrom };
}
