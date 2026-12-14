import { requireOptionalNativeModule } from 'expo';
import * as TaskManager from 'expo-task-manager';

import type { BackgroundJobsRepository } from './index';

/** The expo-task-manager task a wake runs. Renaming it drops wakes already held until bapp opens. */
export const BACKGROUND_TASK = 'bapp-background-fetch';

/** The local Expo module in `modules/background-jobs` (Kotlin). Present only in the Android custom build. */
type BackgroundJobsModule = {
  /** Registers `taskName` with expo-task-manager under the module's consumer, so a wake can run it. */
  registerAsync(taskName: string): Promise<void>;
  /** Holds one WorkManager wake `delayMs` from now, with network, replacing the one held. */
  wakeInAsync(delayMs: number): Promise<void>;
  cancelAsync(): Promise<void>;
};

/**
 * WorkManager wakes through `modules/background-jobs`. At a wake, expo-task-manager starts bapp's JS
 * with no screen (or uses the running JS) and runs `BACKGROUND_TASK`, whose handler `onWake` set.
 */
export class NativeBackgroundJobsRepository implements BackgroundJobsRepository {
  private registered: Promise<void> | null = null;

  constructor(
    private readonly native: BackgroundJobsModule,
    private readonly now: () => number = Date.now,
  ) {}

  onWake(handler: () => Promise<void>): void {
    TaskManager.defineTask(BACKGROUND_TASK, async () => {
      await handler();
    });
  }

  async wakeAt(at: string): Promise<void> {
    await this.register();
    await this.native.wakeInAsync(Math.max(0, Date.parse(at) - this.now()));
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
