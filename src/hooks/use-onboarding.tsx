import { createContext, type ReactNode, use, useState } from 'react';

import { choiceFromSaved, ONBOARDING_UPI_APPS, savedUpiApps, type UpiAppChoice } from '@/services/upi-app-choice';
import {
  canRemoveWalletDraft,
  DEFAULT_WALLET_DRAFTS,
  draftAmountLabel,
  newWalletDraft,
  onboardingWalletInputs,
  removeWalletDraft,
  saveWalletDraft,
  type WalletDraft,
} from '@/services/wallet-setup';

import { useServices } from './use-services';
import { useUpiChoiceEditor } from './use-upi-apps';
import { useCompleteOnboarding } from './use-wallets';

export { CATEGORY_LABELS, OTHER_WALLET_NAME, WALLET_EMOJIS, type WalletDraft } from '@/services/wallet-setup';

type Draft = {
  wallets: WalletDraft[];
  setWallets: (wallets: WalletDraft[]) => void;
  apps: UpiAppChoice;
  setApps: (apps: UpiAppChoice) => void;
};

const OnboardingContext = createContext<Draft | null>(null);

/**
 * Holds the onboarding answers while the person moves between the four steps (SPEC.md F1).
 * Mount it in the onboarding layout. Nothing is saved until Finish.
 */
export function OnboardingProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<WalletDraft[]>(() => [...DEFAULT_WALLET_DRAFTS]);
  const [apps, setApps] = useState<UpiAppChoice>(() => choiceFromSaved(ONBOARDING_UPI_APPS));
  return <OnboardingContext value={{ wallets, setWallets, apps, setApps }}>{children}</OnboardingContext>;
}

function useDraft(): Draft {
  const draft = use(OnboardingContext);
  if (!draft) throw new Error('Onboarding screens must be inside <OnboardingProvider>');
  return draft;
}

/** A wallet tile on the "Your wallets" step. */
export type WalletDraftTile = WalletDraft & { amountLabel: string };

/**
 * Step 2, "Your wallets". `save` checks the sheet with the wallet rules and returns the message
 * to show, or null when saved (success haptic: wallet created). `index` null adds a wallet.
 */
export function useOnboardingWallets() {
  const { wallets, setWallets } = useDraft();
  const { haptics } = useServices();
  const tiles: WalletDraftTile[] = wallets.map((w) => ({ ...w, amountLabel: draftAmountLabel(w) }));

  const save = (index: number | null, draft: WalletDraft): string | null => {
    const result = saveWalletDraft(wallets, index, draft);
    if (!result.ok) {
      void haptics.notify('error');
      return result.message;
    }
    setWallets(result.drafts);
    void haptics.notify('success');
    return null;
  };

  const remove = (index: number) => {
    if (!canRemoveWalletDraft(wallets)) return;
    void haptics.impact('heavy');
    setWallets(removeWalletDraft(wallets, index));
  };

  const check = onboardingWalletInputs(wallets);
  return {
    tiles,
    save,
    remove,
    canRemove: canRemoveWalletDraft(wallets),
    blank: () => newWalletDraft(wallets),
    /** The first problem that stops Continue, or null. */
    problem: check.ok ? null : check.message,
  };
}

/** Step 3, "Your UPI apps": pick and order. The first picked app is the default. */
export function useOnboardingUpiApps() {
  const { apps, setApps } = useDraft();
  return useUpiChoiceEditor(apps, setApps);
}

/**
 * Step 4 "Finish" (SPEC.md F1 step 5): saves wallets, "Other" and UPI apps, runs the first cycle,
 * fires the success haptic. The root layout then swaps to Home because `onboardedAt` is set.
 */
export function useFinishOnboarding() {
  const { wallets, apps } = useDraft();
  const { haptics } = useServices();
  const complete = useCompleteOnboarding();

  const finish = async (): Promise<boolean> => {
    const check = onboardingWalletInputs(wallets);
    if (!check.ok) {
      void haptics.notify('error');
      return false;
    }
    const created = await complete.run(check.inputs, savedUpiApps(apps));
    void haptics.notify(created ? 'success' : 'error');
    return created !== undefined;
  };

  const problem = onboardingWalletInputs(wallets);
  return { finish, state: complete.state, problem: problem.ok ? null : problem.message };
}
