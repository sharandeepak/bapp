import { canDetectOnDevice, nextStep, ONBOARDING_STEPS, stepCta, stepProgress, type OnboardingStep } from './onboarding-steps';

// SPEC.md F1: nine steps, then You're set. Steps 5 to 9 set up payment detection on Android only.
// Connect Gmail comes after the SMS step (.scratch/bank-email/spec.md, onboarding).
describe('ONBOARDING_STEPS', () => {
  it('lists the nine steps in order, then You are set', () => {
    expect(ONBOARDING_STEPS).toEqual(['welcome', 'wallets', 'upi-apps', 'how-it-works', 'notifications', 'upi-notifications', 'sms', 'gmail', 'wallet-card', 'done']);
  });
});

// SPEC.md F1: the progress bar reads "n of 9"; You're set reads "Done" with a full bar.
describe('stepProgress', () => {
  it.each<{ case: string; step: OnboardingStep; expected: { label: string; fraction: number } }>([
    { case: 'first step', step: 'welcome', expected: { label: '1 of 9', fraction: 1 / 9 } },
    { case: 'third step', step: 'upi-apps', expected: { label: '3 of 9', fraction: 3 / 9 } },
    { case: 'how it works is step 4', step: 'how-it-works', expected: { label: '4 of 9', fraction: 4 / 9 } },
    { case: 'notification access is step 5', step: 'notifications', expected: { label: '5 of 9', fraction: 5 / 9 } },
    { case: 'Connect Gmail is step 8', step: 'gmail', expected: { label: '8 of 9', fraction: 8 / 9 } },
    { case: 'last numbered step', step: 'wallet-card', expected: { label: '9 of 9', fraction: 1 } },
    { case: 'You are set says Done', step: 'done', expected: { label: 'Done', fraction: 1 } },
  ])('$case', ({ step, expected }) => {
    expect(stepProgress(step)).toEqual(expected);
  });
});

// SPEC.md F1: Continue and "Not now" both go to the next step. Off Android, step 4 goes straight to You're set.
describe('nextStep', () => {
  it.each<{ case: string; step: OnboardingStep; onDevice: boolean; expected: OnboardingStep | null }>([
    { case: 'welcome to wallets', step: 'welcome', onDevice: true, expected: 'wallets' },
    { case: 'wallets to UPI apps', step: 'wallets', onDevice: false, expected: 'upi-apps' },
    { case: 'UPI apps to how it works', step: 'upi-apps', onDevice: false, expected: 'how-it-works' },
    { case: 'how it works to notification access on Android', step: 'how-it-works', onDevice: true, expected: 'notifications' },
    { case: 'how it works to You are set off Android', step: 'how-it-works', onDevice: false, expected: 'done' },
    { case: 'notification access to UPI app notifications', step: 'notifications', onDevice: true, expected: 'upi-notifications' },
    { case: 'UPI app notifications to bank SMS', step: 'upi-notifications', onDevice: true, expected: 'sms' },
    { case: 'bank SMS to Connect Gmail', step: 'sms', onDevice: true, expected: 'gmail' },
    { case: 'Connect Gmail to wallet card', step: 'gmail', onDevice: true, expected: 'wallet-card' },
    { case: 'wallet card to You are set', step: 'wallet-card', onDevice: true, expected: 'done' },
    { case: 'nothing after You are set', step: 'done', onDevice: true, expected: null },
  ])('$case', ({ step, onDevice, expected }) => {
    expect(nextStep(step, onDevice)).toBe(expected);
  });
});

// Design `onb-1` to `onb-9`: the bottom pill's label.
describe('stepCta', () => {
  it.each<{ case: string; step: OnboardingStep; onDevice: boolean; expected: string }>([
    { case: 'welcome', step: 'welcome', onDevice: true, expected: 'Get started' },
    { case: 'wallets', step: 'wallets', onDevice: true, expected: 'Continue' },
    { case: 'how it works on Android offers the setup', step: 'how-it-works', onDevice: true, expected: 'Set up in 5 steps' },
    { case: 'how it works off Android has no setup to offer', step: 'how-it-works', onDevice: false, expected: 'Continue' },
    { case: 'a setup step', step: 'sms', onDevice: true, expected: 'Continue' },
    { case: 'You are set', step: 'done', onDevice: false, expected: 'Go to Home' },
  ])('$case', ({ step, onDevice, expected }) => {
    expect(stepCta(step, onDevice)).toBe(expected);
  });
});

// SPEC.md F1: steps 5 to 9 run only where bapp can open Android settings or read notifications.
describe('canDetectOnDevice', () => {
  it.each<{ case: string; settingsAvailable: boolean; access: 'granted' | 'denied' | 'undetermined' | 'unavailable'; expected: boolean }>([
    { case: 'web: no settings openers, no notification access', settingsAvailable: false, access: 'unavailable', expected: false },
    { case: 'Android: settings openers present', settingsAvailable: true, access: 'unavailable', expected: true },
    { case: 'Android: notification access not turned on yet', settingsAvailable: false, access: 'undetermined', expected: true },
    { case: 'Android: notification access granted', settingsAvailable: false, access: 'granted', expected: true },
    { case: 'both present', settingsAvailable: true, access: 'granted', expected: true },
  ])('$case', ({ settingsAvailable, access, expected }) => {
    expect(canDetectOnDevice(settingsAvailable, access)).toBe(expected);
  });
});
