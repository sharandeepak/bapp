/**
 * Background jobs (.scratch/bank-email/spec.md, background; ticket 15; ADR 0002): wake bapp's JS with
 * no UI, so mail sync can fetch while bapp is closed. Real in the Android custom build
 * (`modules/background-jobs`: WorkManager, then expo-task-manager starts JS), a memory fake in tests
 * and on web. Two kinds of wake, which run the same task:
 * - the repeating job, the safety net: one WorkManager periodic job that runs every interval it was
 *   given, with network, whether or not a wake's JS starts. Android may run it later, never earlier.
 * - a one-off wake now (a Gmail notification, a wait left when bapp leaves): expedited where Android
 *   allows. It holds nothing after it.
 */
export interface BackgroundJobsRepository {
  /**
   * Runs `handler` at each wake. Call once, while the JS bundle loads (the root `index.ts`): a wake
   * with bapp closed starts JS with no screen, so a handler set from a component is never there.
   */
  onWake(handler: () => Promise<void>): void;
  /**
   * Holds the repeating job at `intervalMs`. The first call starts it one interval from now; a later
   * one changes the interval in place and keeps its timing. A call that fails leaves the job as it was.
   */
  repeatEvery(intervalMs: number): Promise<void>;
  /** Asks for one wake as soon as Android allows, replacing a one-off wake not yet run. */
  wakeNow(): Promise<void>;
  /** Drops the repeating job and any one-off wake. */
  cancel(): Promise<void>;
}
