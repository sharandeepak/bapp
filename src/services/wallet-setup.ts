// SPEC.md F1 (the wallets onboarding starts with) and section 8 (Manage wallets reorder).
// Pure rules for wallets before they are saved.
import { parseAmountInput } from '@/lib/money';
import { moveItem } from '@/lib/list';
import type { CategoryTag, UnusedMoney, WalletColorKey, WalletInput } from '@/types/ledger';

import { validateWalletInput, WalletError } from './wallet-service';

/** A wallet with its amount as typed. */
export type WalletDraft = {
  name: string;
  icon: string;
  colorKey: WalletColorKey;
  categoryTag: CategoryTag | null;
  amountText: string;
  unusedMoney: UnusedMoney;
};

/** SPEC.md F1: what Skip gives, Food ₹1,000 and Entertainment ₹500. */
export const DEFAULT_WALLET_DRAFTS: readonly WalletDraft[] = [
  { name: 'Food', icon: '🍜', colorKey: 'lavender', categoryTag: 'food', amountText: '1000', unusedMoney: 'expire' },
  { name: 'Entertainment', icon: '🎬', colorKey: 'apricot', categoryTag: 'entertainment', amountText: '500', unusedMoney: 'carry' },
];

export const CATEGORY_LABELS: Record<CategoryTag, string> = {
  food: 'Food',
  groceries: 'Groceries',
  entertainment: 'Entertainment',
  travel: 'Transport',
  shopping: 'Shopping',
  bills: 'Bills',
  health: 'Health',
};

/** The fixed "Other" wallet's name. Drafts cannot take its name. */
export const OTHER_WALLET_NAME = 'Other';

export type DraftCheck = { ok: true; input: WalletInput } | { ok: false; message: string };

/**
 * Checks one draft against the wallet rules (SPEC.md F1, F7). `others` are the other drafts:
 * names must differ from theirs and from "Other" in any letter case.
 */
export function checkWalletDraft(draft: WalletDraft, others: readonly WalletDraft[]): DraftCheck {
  const monthlyAmount = parseAmountInput(draft.amountText);
  if (monthlyAmount === null) return { ok: false, message: 'Enter a monthly amount.' };
  try {
    const input = validateWalletInput(
      { name: draft.name, icon: draft.icon, colorKey: draft.colorKey, categoryTag: draft.categoryTag, monthlyAmount, unusedMoney: draft.unusedMoney },
      [OTHER_WALLET_NAME, ...others.map((d) => d.name.trim())],
    );
    return { ok: true, input };
  } catch (error) {
    if (error instanceof WalletError) return { ok: false, message: error.message };
    throw error;
  }
}

export type OnboardingWallets = { ok: true; inputs: WalletInput[] } | { ok: false; message: string };

/** The inputs `completeOnboarding` takes, or the first problem to show. */
export function onboardingWalletInputs(drafts: readonly WalletDraft[]): OnboardingWallets {
  if (drafts.length === 0) return { ok: false, message: 'Add at least one wallet besides Other.' };
  const inputs: WalletInput[] = [];
  for (const [i, draft] of drafts.entries()) {
    const check = checkWalletDraft(draft, drafts.slice(0, i));
    if (!check.ok) return { ok: false, message: `${draft.name.trim() || 'A wallet'}: ${check.message}` };
    inputs.push(check.input);
  }
  return { ok: true, inputs };
}

/**
 * Manage wallets: the full order after dragging `id` to `toIndex` among the movable wallets.
 * "Other" (system) wallets stay after the rest, in their current order.
 */
export function walletOrderAfterMove(wallets: readonly { id: string; isSystem: boolean }[], id: string, toIndex: number): string[] {
  const movable = wallets.filter((w) => !w.isSystem).map((w) => w.id);
  const fixed = wallets.filter((w) => w.isSystem).map((w) => w.id);
  return [...moveItem(movable, id, toIndex), ...fixed];
}
