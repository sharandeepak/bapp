// SPEC.md F1: onboarding is nine steps, then You're set. Steps 4 to 9 set up payment detection
// (.scratch/payment-signals/spec.md, .scratch/bank-email/spec.md); steps 5 to 9 run only on Android.
import type { PermissionState } from '@/types/device';

export type OnboardingStep =
  | 'welcome'
  | 'wallets'
  | 'upi-apps'
  | 'how-it-works'
  | 'notifications'
  | 'upi-notifications'
  | 'sms'
  | 'gmail'
  | 'wallet-card'
  | 'done';

/** In order. Each id is also the route name under `/onboarding/`. */
export const ONBOARDING_STEPS: readonly OnboardingStep[] = ['welcome', 'wallets', 'upi-apps', 'how-it-works', 'notifications', 'upi-notifications', 'sms', 'gmail', 'wallet-card', 'done'];

/** Steps the progress bar counts. You're set is not one of them. */
export const NUMBERED_STEPS = 9;

/** The progress bar: "n of 9" and the filled share, or "Done" and full on You're set. */
export function stepProgress(step: OnboardingStep): { label: string; fraction: number } {
  if (step === 'done') return { label: 'Done', fraction: 1 };
  const n = ONBOARDING_STEPS.indexOf(step) + 1;
  return { label: `${n} of ${NUMBERED_STEPS}`, fraction: n / NUMBERED_STEPS };
}

/**
 * Where Continue and "Not now" go. Off Android there is nothing to set up, so "How it works"
 * goes straight to You're set. Null after You're set.
 */
export function nextStep(step: OnboardingStep, onDevice: boolean): OnboardingStep | null {
  if (step === 'how-it-works' && !onDevice) return 'done';
  const i = ONBOARDING_STEPS.indexOf(step);
  return ONBOARDING_STEPS[i + 1] ?? null;
}

/** The bottom pill's label (design `onb-1` to `onb-9`). */
export function stepCta(step: OnboardingStep, onDevice: boolean): string {
  switch (step) {
    case 'welcome':
      return 'Get started';
    case 'how-it-works':
      return onDevice ? 'Set up in 5 steps' : 'Continue';
    case 'done':
      return 'Go to Home';
    default:
      return 'Continue';
  }
}

/**
 * Steps 5 to 9 need the Android custom build: the settings openers are there, or the
 * notification listener reports an access state. Web, iOS and Expo Go have neither.
 */
export function canDetectOnDevice(settingsAvailable: boolean, notificationAccess: PermissionState): boolean {
  return settingsAvailable || notificationAccess !== 'unavailable';
}
