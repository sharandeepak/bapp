import { requireOptionalNativeModule } from 'expo';
import * as TaskManager from 'expo-task-manager';

import type { BackgroundJobsRepository } from './index';

/** The expo-task-manager task a wake runs. Renaming it drops wakes already held until bapp opens. */
export const BACKGROUND_TASK = 'bapp-background-fetch';

/** The local Expo module in `modules/background-jobs` (Kotlin). Present only in the Android custom build. */
type BackgroundJobsModule = {
  /** Registers `taskName` with expo-task-manager under the module's consumer, so a wake can run it. */
  registerAsync(taskName: string): Promise<void>;
  /** Holds the WorkManager periodic job at `intervalMs`, with network (ExistingPeriodicWorkPolicy.UPDATE). */
  repeatEveryAsync(intervalMs: number): Promise<void>;
  /** Asks for one expedited WorkManager wake now, with network. */
  wakeNowAsync(): Promise<void>;
  /** Drops the periodic job and any one-off wake. */
  cancelAsync(): Promise<void>;
};

/**
 * WorkManager wakes through `modules/background-jobs`. At a wake, expo-task-manager starts bapp's JS
 * with no screen (or uses the running JS) and runs `BACKGROUND_TASK`, whose handler `onWake` set.
 */
export class NativeBackgroundJobsRepository implements BackgroundJobsRepository {
  private registered: Promise<void> | null = null;

  constructor(private readonly native: BackgroundJobsModule) {}

  onWake(handler: () => Promise<void>): void {
    TaskManager.defineTask(BACKGROUND_TASK, async () => {
      await handler();
    });
  }

  async repeatEvery(intervalMs: number): Promise<void> {
    await this.register();
    await this.native.repeatEveryAsync(intervalMs);
  }

  async wakeNow(): Promise<void> {
    await this.register();
    await this.native.wakeNowAsync();
  }

  async cancel(): Promise<void> {
    await this.native.cancelAsync();
  }

  /** Once per JS process. expo-task-manager keeps the registration across restarts. */
  private register(): Promise<void> {
    this.registered ??= this.native.registerAsync(BACKGROUND_TASK).catch((error: unknown) => {
      this.registered = null;
      throw error;
    });
    return this.registered;
  }
}

/** The module, or null where it is missing (iOS, Expo Go). */
export function nativeBackgroundJobs(): BackgroundJobsModule | null {
  return requireOptionalNativeModule<BackgroundJobsModule>('BappBackgroundJobs');
}
