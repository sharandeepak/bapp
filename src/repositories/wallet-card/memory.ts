import type { CardAccess, CardChoice, CardRequest, CardState } from '@/types/payments';

import type { WalletCardRepository } from './index';
import { cardRequestTimeMs } from './request';

/** Fake card for tests, web and Expo Go. `addChoice` stands in for a choice made on the card. */
export class MemoryWalletCardRepository implements WalletCardRepository {
  private choices: CardChoice[] = [];
  /** The last state published for the card. Tests read it. */
  published: CardState | null = null;
  /** Every show request, oldest first. Tests read it. */
  readonly shown: CardRequest[] = [];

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

  /** Records the request. Opens only when the card could show at all; the card's own rules are native. Throws on a bad time, as native does. */
  async show(request: CardRequest): Promise<boolean> {
    cardRequestTimeMs(request);
    this.shown.push({ ...request });
    return this.access_ === 'ready';
  }

  /** Records a choice as the card would. A choice with the same id replaces the earlier one (Change). */
  addChoice(choice: CardChoice): void {
    this.choices = [...this.choices.filter((c) => c.id !== choice.id), { ...choice }];
  }
}
