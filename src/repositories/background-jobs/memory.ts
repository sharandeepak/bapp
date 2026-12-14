import type { BackgroundJobsRepository } from './index';

/**
 * Background jobs for tests and web. Holds the wake Android would hold; tests play Android by
 * reading `next`, moving the clock there and calling the service's background run. Web never wakes.
 */
export class MemoryBackgroundJobsRepository implements BackgroundJobsRepository {
  /** The wake held now, or null. */
  next: string | null = null;
  /** Every wake asked for, in order. */
  readonly wakes: string[] = [];
  handler: (() => Promise<void>) | null = null;

  onWake(handler: () => Promise<void>): void {
    this.handler = handler;
  }

  async wakeAt(at: string): Promise<void> {
    this.next = at;
    this.wakes.push(at);
  }

  async cancel(): Promise<void> {
    this.next = null;
  }
}
