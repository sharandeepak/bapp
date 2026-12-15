/**
 * Background jobs (.scratch/bank-email/spec.md, modules; ticket 15): wakes bapp's JS with no UI at a
 * time, so mail sync can fetch while bapp is closed. Real in the Android custom build
 * (`modules/background-jobs`: WorkManager, then expo-task-manager starts JS), a memory fake in tests
 * and on web. One wake is held at a time; Android may run it later than asked, never earlier.
 */
export interface BackgroundJobsRepository {
  /**
   * Runs `handler` at each wake. Call once, while the JS bundle loads (the root `index.ts`): a wake
   * with bapp closed starts JS with no screen, so a handler set from a component is never there.
   */
  onWake(handler: () => Promise<void>): void;
  /** Holds one wake at `at` (ISO), replacing the one held. A time in the past wakes as soon as Android allows. */
  wakeAt(at: string): Promise<void>;
  /** Drops the wake held. */
  cancel(): Promise<void>;
}
