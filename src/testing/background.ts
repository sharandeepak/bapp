// Test helper: plays Android for the background wakes (ticket 15, ADR 0002). Runs the one-off wake
// the memory background jobs repository holds and the repeating job at its time, each in a new JS
// process unless told otherwise. A wake waits inside itself for a wait due soon (`wakeAgainIn`), as
// `src/providers/background-task.ts` does; that wait is an event here, so a test can post a Gmail
// notification while a wake waits. Work asked while a wake runs waits for it to end, as WorkManager's
// `wakeAgain` and mail sync's own queue of wakes do.
import type { MemoryBackgroundJobsRepository } from '@/repositories/background-jobs/memory';
import type { Services } from '@/services';
import type { MovableClock } from '@/services/clock';
import { wakeAgainIn } from '@/services/fetch-policy';

type Wake = { services: Services; startedAt: string; launch: 'schedule' | 'one-off'; at: string };

const later = (a: string, b: string) => (a >= b ? a : b);

export function playAndroid(jobs: MemoryBackgroundJobsRepository, clock: MovableClock, build: () => Services) {
  /** A wake waiting inside itself, and when it goes on. */
  let waiting: Wake | null = null;
  /** Every wake started, by what launched it, at its start. */
  const started: { launch: 'schedule' | 'one-off'; at: string }[] = [];

  /** Runs the wake once more; returns the wake if it waits inside itself again, else ends it. */
  async function step(wake: Wake): Promise<Wake | null> {
    let again: string | null = null;
    try {
      again = await wake.services.mailSync.background();
    } catch {
      // The task handler catches it: nothing on screen to show it.
    }
    const ms = again === null ? null : wakeAgainIn(again, wake.startedAt, clock.now());
    if (ms !== null) return { ...wake, at: new Date(Date.parse(clock.now()) + ms).toISOString() };
    if (wake.launch === 'schedule') jobs.repeated(clock.now());
    return null;
  }

  return {
    started,
    /** Whether a wake is waiting inside itself now. */
    waiting: () => waiting !== null,
    /** Android ends the process while a wake waits inside itself: what it waited for stays saved. */
    kill(): void {
      if (waiting?.launch === 'schedule') jobs.repeated(clock.now());
      waiting = null;
    },
    /**
     * bapp stays closed until `until`: every wake due runs on time. `sameProcess`: the wakes run in
     * these services, as when bapp's own process is still alive.
     */
    async until(until: string, opts: { sameProcess?: Services } = {}): Promise<void> {
      for (;;) {
        if (waiting) {
          if (waiting.at > until) break;
          clock.set(later(waiting.at, clock.now()));
          waiting = await step(waiting);
          continue;
        }
        const oneOff = jobs.next;
        const repeat = jobs.repeatAt;
        const next = oneOff === null ? repeat : repeat === null || oneOff <= repeat ? oneOff : repeat;
        if (next === null || next > until) break;
        clock.set(later(next, clock.now()));
        const launch = next === oneOff ? 'one-off' : 'schedule';
        if (launch === 'one-off') jobs.next = null; // WorkManager consumed the wake
        started.push({ launch, at: clock.now() });
        waiting = await step({ services: opts.sameProcess ?? build(), startedAt: clock.now(), launch, at: clock.now() });
      }
      if (until > clock.now()) clock.set(until);
    },
  };
}

export type Android = ReturnType<typeof playAndroid>;
