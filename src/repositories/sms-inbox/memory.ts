import type { PermissionState } from '@/types/device';
import type { CardAccess, CardChoice, CardState, InboxSms } from '@/types/payments';

import type { SmsInboxRepository } from './index';

/** Fake inbox for tests, web and Expo Go. `simulate` adds a message; `addCardChoice` stands in for the card. */
export class MemorySmsInboxRepository implements SmsInboxRepository {
  private readonly messages: InboxSms[] = [];
  private choices: CardChoice[] = [];
  /** The last state published for the card. Tests read it. */
  published: CardState | null = null;

  constructor(
    private state: PermissionState = 'unavailable',
    private access: CardAccess = 'unavailable',
  ) {}

  async permission(): Promise<PermissionState> {
    return this.state;
  }

  async requestPermission(): Promise<PermissionState> {
    return this.state;
  }

  async readSince(iso: string): Promise<InboxSms[]> {
    return this.messages
      .filter((m) => m.receivedAt >= iso)
      .sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : 0))
      .map((m) => ({ ...m }));
  }

  simulate(sms: InboxSms): void {
    this.messages.push({ ...sms });
  }

  async cardAccess(): Promise<CardAccess> {
    return this.access;
  }

  async requestCardAccess(): Promise<CardAccess> {
    return this.access;
  }

  async publishCardState(state: CardState): Promise<void> {
    this.published = JSON.parse(JSON.stringify(state)) as CardState;
  }

  async listCardChoices(): Promise<CardChoice[]> {
    return this.choices.map((c) => ({ ...c }));
  }

  async removeCardChoices(ids: string[]): Promise<void> {
    const drop = new Set(ids);
    this.choices = this.choices.filter((c) => !drop.has(c.id));
  }

  /** Records a choice as the card would. A choice with the same id replaces the earlier one (Change). */
  addCardChoice(choice: CardChoice): void {
    this.choices = [...this.choices.filter((c) => c.id !== choice.id), { ...choice }];
  }
}
