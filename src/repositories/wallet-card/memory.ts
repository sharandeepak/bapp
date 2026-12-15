import type { CardAccess, CardChoice, CardRequest, CardState } from '@/types/payments';

import type { WalletCardRepository } from './index';
import { cardRequestTimeMs } from './request';

/** Fake card for tests, web and Expo Go. `addChoice` stands in for a choice made on the card. */
export class MemoryWalletCardRepository implements WalletCardRepository {
  private choices: CardChoice[] = [];
  /** The last state published for the card. Tests read it. */
  published: CardState | null = null;
  /** Every request sent, oldest first. Tests read it. */
  readonly shown: CardRequest[] = [];
  /** Each `show` call's requests, as sent. Tests read it. */
  readonly batches: CardRequest[][] = [];

  constructor(private access_: CardAccess = 'unavailable') {}

  async access(): Promise<CardAccess> {
    return this.access_;
  }

  async requestAccess(): Promise<CardAccess> {
    return this.access_;
  }

  async publishState(state: CardState): Promise<void> {
    this.published = JSON.parse(JSON.stringify(state)) as CardState;
  }

  async listChoices(): Promise<CardChoice[]> {
    return this.choices.map((c) => ({ ...c }));
  }

  async removeChoices(ids: string[]): Promise<void> {
    const drop = new Set(ids);
    this.choices = this.choices.filter((c) => !drop.has(c.id));
  }

  /** Records the requests. Queues them all only when the card could show at all; the card's own rules are native. Throws on a bad time, as native does. */
  async show(requests: CardRequest[]): Promise<number> {
    requests.forEach(cardRequestTimeMs);
    if (requests.length === 0) return 0;
    this.batches.push(requests.map((r) => ({ ...r })));
    this.shown.push(...requests.map((r) => ({ ...r })));
    return this.access_ === 'ready' ? requests.length : 0;
  }

  /** Records a choice as the card would. A choice with the same id replaces the earlier one (Change). */
  addChoice(choice: CardChoice): void {
    this.choices = [...this.choices.filter((c) => c.id !== choice.id), { ...choice }];
  }
}
