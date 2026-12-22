// The one owner of the repeating background job (ADR 0002, ADR 0003). Bank email needs it on the
// day and night schedule; subscriptions need it to move their reminders forward while bapp stays
// closed. Nothing else calls `backgroundJobs.repeatEvery` or `backgroundJobs.cancel`.
import type { BackgroundFetchState } from '@/types/fetch';

import { repeatInterval } from './fetch-policy';
import type { Repositories, ServiceDeps } from './index';

/** With no mailbox, reminders only need the plan moved forward now and then: two charges are always set. */
const SUBSCRIPTION_INTERVAL_MS = 12 * 60 * 60 * 1000;

export class RepeatingJob {
  private steps: Promise<void> = Promise.resolve();

  constructor(
    private readonly repos: Pick<Repositories, 'backgroundJobs' | 'mail' | 'subscriptions'>,
    private readonly deps: Pick<ServiceDeps, 'clock' | 'settings'>,
  ) {}

  /**
   * Runs `step` after every earlier one, so two changes of the job, or of the `backgroundFetch`
   * setting that keeps its interval, never interleave. Do not nest.
   */
  exclusive<T>(step: () => Promise<T>): Promise<T> {
    const next = this.steps.then(step, step);
    this.steps = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /** A subscription was added, changed or cancelled: starts, changes or drops the job when its interval changed. */
  refresh(): Promise<void> {
    return this.exclusive(async () => {
      await this.hold(this.deps.clock.now(), false);
    });
  }

  /** Reset app: drops the job and any one-off wake. */
  drop(): Promise<void> {
    return this.exclusive(() => this.repos.backgroundJobs.cancel());
  }

  /**
   * Holds the job at the interval both needs ask for, else drops every wake. Call inside
   * `exclusive`. `register`: bapp opened or left, so the job is held again even at the same interval;
   * a wake changes it only when the interval changed (day to night, the last night interval, night to
   * day). A call that fails leaves the job at its old interval, never stopped. Returns whether a
   * mailbox can be fetched.
   */
  async hold(now: string, register: boolean): Promise<boolean> {
    const { backgroundJobs, mail } = this.repos;
    const fetchable = (await mail.listMailboxes()).some((m) => m.state === 'connected');
    const every = fetchable ? repeatInterval(now) : (await this.hasReminders()) ? SUBSCRIPTION_INTERVAL_MS : undefined;
    const state = await this.deps.settings.get('backgroundFetch');
    if (every === undefined) await backgroundJobs.cancel();
    else if (register || state.repeatMs !== every) await backgroundJobs.repeatEvery(every);
    if (state.repeatMs !== every) await this.deps.settings.set('backgroundFetch', withInterval(state, every));
    return fetchable;
  }

  private async hasReminders(): Promise<boolean> {
    return (await this.repos.subscriptions.list()).some((s) => s.state !== 'cancelled' && s.remindersOn);
  }
}

function withInterval({ repeatMs: _old, ...state }: BackgroundFetchState, every: number | undefined): BackgroundFetchState {
  return every === undefined ? state : { ...state, repeatMs: every };
}
