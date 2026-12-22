// SPEC.md F1 step 2 (create wallets in onboarding) and section 8 (Manage wallets reorder).
// Pure rules for the wallets a person drafts before they are saved.
import { formatINR, parseAmountInput } from '@/lib/money';
import { moveItem } from '@/lib/list';
import { type CategoryTag, type UnusedMoney, WALLET_COLOR_KEYS, type WalletColorKey, type WalletInput } from '@/types/ledger';

import { validateWalletInput, WalletError } from './wallet-service';

/** A wallet as the onboarding sheet edits it. `amountText` is what the person typed. */
export type WalletDraft = {
  name: string;
  icon: string;
  colorKey: WalletColorKey;
  categoryTag: CategoryTag | null;
  amountText: string;
  unusedMoney: UnusedMoney;
};

/** SPEC.md F1: "Food ₹1,000 and Entertainment ₹500 pre-filled". Look from design `onb-2`. */
export const DEFAULT_WALLET_DRAFTS: readonly WalletDraft[] = [
  { name: 'Food', icon: '🍜', colorKey: 'lavender', categoryTag: 'food', amountText: '1000', unusedMoney: 'expire' },
  { name: 'Entertainment', icon: '🎬', colorKey: 'apricot', categoryTag: 'entertainment', amountText: '500', unusedMoney: 'carry' },
];

/** Emoji choices for the wallet icon. */
export const WALLET_EMOJIS: readonly string[] = ['🍜', '🛒', '🎬', '✈️', '🛍️', '☕', '🚕', '💊', '🎁', '📚', '🏠', '💡', '🐾', '🎮', '👕', '💰'];

export const CATEGORY_LABELS: Record<CategoryTag, string> = {
  food: 'Food',
  groceries: 'Groceries',
  entertainment: 'Entertainment',
  travel: 'Transport',
  shopping: 'Shopping',
  bills: 'Bills',
  health: 'Health',
};

/** The fixed "Other" wallet's name. Onboarding shows it locked; drafts cannot take its name. */
export const OTHER_WALLET_NAME = 'Other';

/** A blank draft for "Add wallet": the first accent no other draft uses (or lavender), no tag, expire. */
export function newWalletDraft(existing: readonly WalletDraft[]): WalletDraft {
  const used = new Set(existing.map((d) => d.colorKey));
  const colorKey = WALLET_COLOR_KEYS.find((key) => !used.has(key)) ?? 'lavender';
  return { name: '', icon: '💰', colorKey, categoryTag: null, amountText: '', unusedMoney: 'expire' };
}

/** "₹1,000 a month" for a tile, or "Set an amount" when the typed text is not an amount. */
export function draftAmountLabel(draft: WalletDraft): string {
  const paise = parseAmountInput(draft.amountText);
  return paise === null || paise === 0 ? 'Set an amount' : `${formatINR(paise)} a month`;
}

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

export type SaveDraftResult = { ok: true; drafts: WalletDraft[] } | { ok: false; message: string };

/** Saves the sheet: replaces the draft at `index`, or adds it when `index` is null. Stores the trimmed name. */
export function saveWalletDraft(drafts: readonly WalletDraft[], index: number | null, draft: WalletDraft): SaveDraftResult {
  const others = drafts.filter((_, i) => i !== index);
  const check = checkWalletDraft(draft, others);
  if (!check.ok) return check;
  const saved = { ...draft, name: check.input.name, icon: check.input.icon };
  const next = [...drafts];
  if (index === null || index < 0 || index >= drafts.length) next.push(saved);
  else next[index] = saved;
  return { ok: true, drafts: next };
}

/** Removes a draft. The last one stays: SPEC.md F1 needs at least one wallet besides "Other". */
export function removeWalletDraft(drafts: readonly WalletDraft[], index: number): WalletDraft[] {
  if (drafts.length <= 1 || index < 0 || index >= drafts.length) return [...drafts];
  return drafts.filter((_, i) => i !== index);
}

export function canRemoveWalletDraft(drafts: readonly WalletDraft[]): boolean {
  return drafts.length > 1;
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
