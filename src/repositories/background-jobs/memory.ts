import type { BackgroundJobsRepository } from './index';

const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

/**
 * Background jobs for tests and web. Holds what WorkManager would hold; tests play Android
 * (`src/testing/background.ts`) by running the one-off wake at `next` and the repeating job at
 * `repeatAt`, and telling this fake when a repeating run ended (`repeated`). Web never wakes.
 */
export class MemoryBackgroundJobsRepository implements BackgroundJobsRepository {
  /** The one-off wake held now (when it was asked), or null. */
  next: string | null = null;
  /** The repeating job's interval, or null when none is held. */
  repeatMs: number | null = null;
  /** When the repeating job runs next, as WorkManager computes it. */
  repeatAt: string | null = null;
  /** Every interval the repeating job was given, in order. */
  readonly intervals: number[] = [];
  /** When the repeating job's last run ended, or it was first held. Its next run counts from here. */
  private periodFrom: string | null = null;
  handler: (() => Promise<void>) | null = null;

  constructor(private readonly now: () => string = () => new Date().toISOString()) {}

  onWake(handler: () => Promise<void>): void {
    this.handler = handler;
  }

  async repeatEvery(intervalMs: number): Promise<void> {
    this.periodFrom ??= this.now();
    this.repeatMs = intervalMs;
    this.intervals.push(intervalMs);
    this.repeatAt = shift(this.periodFrom, intervalMs);
  }

  async wakeNow(): Promise<void> {
    this.next = this.now();
  }

  async cancel(): Promise<void> {
    this.next = null;
    this.repeatMs = null;
    this.repeatAt = null;
    this.periodFrom = null;
  }

  /** Test harness: a repeating run ended at `at`. The next one is one interval later. */
  repeated(at: string): void {
    if (this.repeatMs === null) return;
    this.periodFrom = at;
    this.repeatAt = shift(at, this.repeatMs);
  }
}
