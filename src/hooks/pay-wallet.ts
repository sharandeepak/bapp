// Which wallet chip Pay selects, kept free of React so the rules run in a case table.

export type PayWalletInput = {
  /** Active wallet chips from the latest read. Empty while loading. */
  chipIds: readonly string[];
  /** The chip the person tapped, or null before any tap. */
  pickedId: string | null;
  /** The suggestion from the first read, kept so a later re-read does not move the selection. */
  preselectedId: string | null;
  /** The suggestion from the latest read (SPEC.md section 6). */
  suggestedId: string | null;
};

export type PayWalletSelection = {
  walletId: string | null;
  /** True when the selection is the person's tap. Hides the suggestion reason. */
  picked: boolean;
  /** True when the selection is the latest suggestion, so its reason describes it. */
  suggested: boolean;
};

/**
 * SPEC.md section 4 step 3 and section 6: the suggestion is preselected and the person may pick
 * another chip. A tapped chip wins while it is still a chip. Otherwise the first suggestion stays
 * selected while it is still a chip, so a balance re-read (a hold, an SMS) never moves the wallet
 * the not-enough sheet named. When that wallet was archived, the latest suggestion takes over.
 */
export function selectPayWallet({ chipIds, pickedId, preselectedId, suggestedId }: PayWalletInput): PayWalletSelection {
  const isChip = (id: string | null): id is string => id !== null && chipIds.includes(id);
  const walletId = isChip(pickedId) ? pickedId : isChip(preselectedId) ? preselectedId : isChip(suggestedId) ? suggestedId : null;
  return { walletId, picked: walletId !== null && walletId === pickedId, suggested: walletId !== null && walletId === suggestedId };
}
