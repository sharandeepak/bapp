// SPEC.md F1: onboarding is seven steps, then You're set. Steps 4 to 7 set up payment detection
// (.scratch/payment-signals/spec.md, .scratch/bank-email/spec.md); steps 5 to 7 run only on Android.
// The two notification steps are left out while `NOTIFICATION_READING` is off (SPEC.md D25).
import { NOTIFICATION_READING } from '@/lib/features';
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

const NOTIFICATION_STEPS: readonly OnboardingStep[] = ['notifications', 'upi-notifications'];
const EVERY_STEP: readonly OnboardingStep[] = ['welcome', 'wallets', 'upi-apps', 'how-it-works', 'notifications', 'upi-notifications', 'sms', 'gmail', 'wallet-card', 'done'];

/** The steps in order, with or without the two that need Notification access. */
export function onboardingSteps(notificationReading: boolean): readonly OnboardingStep[] {
  return notificationReading ? EVERY_STEP : EVERY_STEP.filter((step) => !NOTIFICATION_STEPS.includes(step));
}

/** In order. Each id is also the route name under `/onboarding/`. */
export const ONBOARDING_STEPS = onboardingSteps(NOTIFICATION_READING);

/** Steps the progress bar counts. You're set is not one of them. */
export const NUMBERED_STEPS = ONBOARDING_STEPS.length - 1;

/** The setup steps after "How bapp spots payments", which run only on Android. */
const SETUP_STEPS = ONBOARDING_STEPS.slice(ONBOARDING_STEPS.indexOf('how-it-works') + 1, -1);

/** "Step 1 of 3" for a setup step, shown before its subtitle. */
export function setupStepLabel(step: OnboardingStep): string {
  return `Step ${SETUP_STEPS.indexOf(step) + 1} of ${SETUP_STEPS.length}`;
}

/** The progress bar: "n of 7" and the filled share, or "Done" and full on You're set. */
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
      return onDevice ? `Set up in ${SETUP_STEPS.length} steps` : 'Continue';
    case 'done':
      return 'Go to Home';
    default:
      return 'Continue';
  }
}

/**
 * Steps 5 to 7 need the Android custom build: the settings openers are there, or the
 * notification listener reports an access state. Web, iOS and Expo Go have neither.
 */
export function canDetectOnDevice(settingsAvailable: boolean, notificationAccess: PermissionState): boolean {
  return settingsAvailable || notificationAccess !== 'unavailable';
}
