import type { AccountKey, TrackedAccount } from '@/types/accounts';

import type { AccountStateChange, TrackedAccountsRepository } from './index';

const keyOf = (a: AccountKey) => `${a.bankId}:${a.last4}`;
const byKey = (a: TrackedAccount, b: TrackedAccount) => (a.bankId < b.bankId ? -1 : a.bankId > b.bankId ? 1 : a.last4 < b.last4 ? -1 : a.last4 > b.last4 ? 1 : 0);

export class MemoryTrackedAccountsRepository implements TrackedAccountsRepository {
  private readonly rows = new Map<string, TrackedAccount>();

  async list(): Promise<TrackedAccount[]> {
    return [...this.rows.values()].sort(byKey).map((a) => ({ ...a }));
  }

  async noteSeen(accounts: AccountKey[], now: string): Promise<void> {
    for (const { bankId, last4 } of accounts) {
      if (!this.rows.has(keyOf({ bankId, last4 }))) this.rows.set(keyOf({ bankId, last4 }), { bankId, last4, state: 'undecided', firstSeenAt: now });
    }
  }

  async clear(): Promise<void> {
    this.rows.clear();
  }

  async setStates(changes: AccountStateChange[], now: string): Promise<void> {
    for (const { bankId, last4, state } of changes) {
      const saved = this.rows.get(keyOf({ bankId, last4 }));
      this.rows.set(keyOf({ bankId, last4 }), { bankId, last4, state, firstSeenAt: saved?.firstSeenAt ?? now });
    }
  }
}
