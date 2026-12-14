import { createContext, type ReactNode, use, useState } from 'react';

import { nextStep, stepCta, stepProgress, type OnboardingStep } from '@/services/onboarding-steps';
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

import { useAction } from './use-action';
import { useAppNotifCheck } from './use-payment-detection';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';
import { useUpiChoiceEditor } from './use-upi-apps';
import { useCompleteOnboarding } from './use-wallets';

export { ONBOARDING_STEPS, type OnboardingStep } from '@/services/onboarding-steps';
export { CATEGORY_LABELS, OTHER_WALLET_NAME, WALLET_EMOJIS, type WalletDraft } from '@/services/wallet-setup';

type Draft = {
  wallets: WalletDraft[];
  setWallets: (wallets: WalletDraft[]) => void;
  apps: UpiAppChoice;
  setApps: (apps: UpiAppChoice) => void;
};

const OnboardingContext = createContext<Draft | null>(null);

/**
 * Holds the onboarding answers while the person moves between the eight steps (SPEC.md F1).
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

/** The progress bar for a step: "n of 8", or "Done" on You're set. */
export function onboardingProgress(step: OnboardingStep) {
  return stepProgress(step);
}

/**
 * Whether this phone runs steps 5 to 8 (the Android custom build), with the step after `step`
 * and the bottom pill's label. While loading, the pill stays on its Android label.
 */
export function useOnboardingNav(step: OnboardingStep) {
  const { state, retry } = useServiceQuery('onboarding-on-device', (s) => s.paymentDetection.onDevice(), { foreground: true });
  // A failed check counts as "not on Android": You're set still shows every row, and Settings can fix it later.
  const onDevice = state.status === 'ready' ? state.data : state.status === 'loading';
  return { ready: state.status !== 'loading', onDevice, next: nextStep(step, onDevice), cta: stepCta(step, onDevice), retry };
}

/**
 * Step 5, Notification access. `open` opens Android's list; on return the access is read again,
 * and granted turns "Read payment notifications" on. `openAppInfo` is for the greyed-out switch help.
 */
export function useNotificationAccessStep() {
  const { paymentDetection, haptics } = useServices();
  const { state, retry } = useServiceQuery('onboarding-notification-access', (s) => s.paymentDetection.syncNotificationAccess(), { foreground: true });
  const opener = useAction(async (open: () => Promise<void>) => {
    void haptics.impact('light');
    await open();
  });
  return {
    state,
    retry,
    openerState: opener.state,
    open: () => void opener.run(() => paymentDetection.openNotificationAccess()),
    openAppInfo: () => void opener.run(() => paymentDetection.openAppInfo()),
  };
}

/** Step 6, UPI app notifications: one row per app picked in step 3, and the "Is it on?" sheet. */
export function useUpiNotificationsStep() {
  const { apps } = useDraft();
  const picked = savedUpiApps(apps);
  const { state, retry } = useServiceQuery(`onboarding-app-rows:${picked.join(',')}`, (s) => s.paymentDetection.appRows(picked), {
    foreground: true,
    settingKeys: ['upiNotifAnswers'],
  });
  const check = useAppNotifCheck();
  return { state, retry, check };
}

/** Step 8, Wallet card: "Display over other apps", read again on return. */
export function useWalletCardStep() {
  const { paymentDetection, haptics } = useServices();
  const { state, retry } = useServiceQuery('onboarding-overlay', (s) => s.paymentDetection.overlayAccess(), { foreground: true });
  const opener = useAction(async () => {
    void haptics.impact('light');
    await paymentDetection.openOverlaySettings();
  });
  return { state, retry, openerState: opener.state, open: () => void opener.run() };
}

/** You're set: a row per source and per picked app, each with the step Fix goes back to. */
export function useSetupSummary() {
  const { apps } = useDraft();
  const picked = savedUpiApps(apps);
  return useServiceQuery(`onboarding-summary:${picked.join(',')}`, async (s) => s.paymentDetection.setupSummary(picked, await s.paymentDetection.smsPermission()), {
    foreground: true,
    settingKeys: ['upiNotifAnswers', 'smsEnabled', 'notificationsEnabled'],
  });
}

/**
 * You're set "Go to Home" (SPEC.md F1): saves wallets, "Other" and UPI apps, runs the first cycle,
 * fires the success haptic. The root layout then swaps to Home because `onboardedAt` is set.
 */
export function useFinishOnboarding() {
  const { wallets, apps } = useDraft();
  const { haptics } = useServices();
  const complete = useCompleteOnboarding();

  const finish = async (): Promise<boolean> => {
    // A second tap while the first save runs would read as a failure and fire the error haptic.
    if (complete.isRunning()) return false;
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
