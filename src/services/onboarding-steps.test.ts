import { canDetectOnDevice, nextStep, ONBOARDING_STEPS, onboardingSteps, setupStepLabel, stepCta, stepProgress, type OnboardingStep } from './onboarding-steps';

// SPEC.md F1: seven steps, then You're set. Steps 5 to 7 set up payment detection on Android only.
// Connect Gmail comes after the SMS step (.scratch/bank-email/spec.md, onboarding).
// SPEC.md D25: the two notification steps exist only while bapp reads notifications.
describe('onboardingSteps', () => {
  const FIRST: OnboardingStep[] = ['welcome', 'wallets', 'upi-apps', 'how-it-works'];
  const LAST: OnboardingStep[] = ['sms', 'gmail', 'wallet-card', 'done'];
  it.each<{ case: string; reading: boolean; expected: OnboardingStep[] }>([
    { case: 'notification reading off: no notification step', reading: false, expected: [...FIRST, ...LAST] },
    { case: 'notification reading on: both steps before bank SMS', reading: true, expected: [...FIRST, 'notifications', 'upi-notifications', ...LAST] },
  ])('$case', ({ reading, expected }) => {
    expect(onboardingSteps(reading)).toEqual(expected);
  });

  it('is off in this build', () => {
    expect(ONBOARDING_STEPS).toEqual(onboardingSteps(false));
  });
});

// SPEC.md F1: the setup steps after "How bapp spots payments" count themselves.
describe('setupStepLabel', () => {
  it.each<{ step: OnboardingStep; expected: string }>([
    { step: 'sms', expected: 'Step 1 of 3' },
    { step: 'gmail', expected: 'Step 2 of 3' },
    { step: 'wallet-card', expected: 'Step 3 of 3' },
  ])('$step is $expected', ({ step, expected }) => {
    expect(setupStepLabel(step)).toBe(expected);
  });
});

// SPEC.md F1: the progress bar reads "n of 7"; You're set reads "Done" with a full bar.
describe('stepProgress', () => {
  it.each<{ case: string; step: OnboardingStep; expected: { label: string; fraction: number } }>([
    { case: 'first step', step: 'welcome', expected: { label: '1 of 7', fraction: 1 / 7 } },
    { case: 'third step', step: 'upi-apps', expected: { label: '3 of 7', fraction: 3 / 7 } },
    { case: 'how it works is step 4', step: 'how-it-works', expected: { label: '4 of 7', fraction: 4 / 7 } },
    { case: 'bank SMS is step 5', step: 'sms', expected: { label: '5 of 7', fraction: 5 / 7 } },
    { case: 'Connect Gmail is step 6', step: 'gmail', expected: { label: '6 of 7', fraction: 6 / 7 } },
    { case: 'last numbered step', step: 'wallet-card', expected: { label: '7 of 7', fraction: 1 } },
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
    { case: 'how it works to bank SMS on Android', step: 'how-it-works', onDevice: true, expected: 'sms' },
    { case: 'how it works to You are set off Android', step: 'how-it-works', onDevice: false, expected: 'done' },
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
    { case: 'how it works on Android offers the setup', step: 'how-it-works', onDevice: true, expected: 'Set up in 3 steps' },
    { case: 'how it works off Android has no setup to offer', step: 'how-it-works', onDevice: false, expected: 'Continue' },
    { case: 'a setup step', step: 'sms', onDevice: true, expected: 'Continue' },
    { case: 'You are set', step: 'done', onDevice: false, expected: 'Go to Home' },
  ])('$case', ({ step, onDevice, expected }) => {
    expect(stepCta(step, onDevice)).toBe(expected);
  });
});

// SPEC.md F1: steps 5 to 7 run only where bapp can open Android settings or read notifications.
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
