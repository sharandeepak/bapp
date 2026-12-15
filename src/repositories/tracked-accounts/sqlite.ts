import { asc, isNull, sql } from 'drizzle-orm';

import { trackedAccounts } from '@/repositories/db/schema';
import type { Db } from '@/repositories/db/types';
import type { AccountKey, TrackedAccount, TrackedAccountState } from '@/types/accounts';

import type { AccountStateChange, TrackedAccountsRepository } from './index';

export class SqliteTrackedAccountsRepository implements TrackedAccountsRepository {
  constructor(private readonly db: Db) {}

  async list(): Promise<TrackedAccount[]> {
    const rows = await this.db
      .select({ bankId: trackedAccounts.bankId, last4: trackedAccounts.accountLast4, state: trackedAccounts.state, firstSeenAt: trackedAccounts.firstSeenAt })
      .from(trackedAccounts)
      .where(isNull(trackedAccounts.deletedAt))
      .orderBy(asc(trackedAccounts.bankId), asc(trackedAccounts.accountLast4))
      .all();
    return rows.map((r) => ({ ...r, state: r.state as TrackedAccountState }));
  }

  /** One statement. A soft-deleted row comes back undecided, as an account seen for the first time. */
  async noteSeen(accounts: AccountKey[], now: string): Promise<void> {
    // One row per key: SQLite refuses an upsert that touches the same row twice.
    const unique = [...new Map(accounts.map((a) => [`${a.bankId}:${a.last4}`, a])).values()];
    if (unique.length === 0) return;
    await this.db
      .insert(trackedAccounts)
      .values(unique.map((a) => ({ bankId: a.bankId, accountLast4: a.last4, state: 'undecided', firstSeenAt: now, createdAt: now, updatedAt: now })))
      .onConflictDoUpdate({
        target: [trackedAccounts.bankId, trackedAccounts.accountLast4],
        set: {
          state: sql`case when ${trackedAccounts.deletedAt} is null then ${trackedAccounts.state} else 'undecided' end`,
          firstSeenAt: sql`case when ${trackedAccounts.deletedAt} is null then ${trackedAccounts.firstSeenAt} else excluded.first_seen_at end`,
          updatedAt: sql`case when ${trackedAccounts.deletedAt} is null then ${trackedAccounts.updatedAt} else excluded.updated_at end`,
          deletedAt: null,
        },
      });
  }

  async clear(): Promise<void> {
    await this.db.delete(trackedAccounts).run();
  }

  /** One transaction. `first_seen_at` is kept for a saved account. */
  async setStates(changes: AccountStateChange[], now: string): Promise<void> {
    if (changes.length === 0) return;
    this.db.transaction((tx) => {
      for (const c of changes) {
        tx.insert(trackedAccounts)
          .values({ bankId: c.bankId, accountLast4: c.last4, state: c.state, firstSeenAt: now, createdAt: now, updatedAt: now })
          .onConflictDoUpdate({
            target: [trackedAccounts.bankId, trackedAccounts.accountLast4],
            set: {
              state: c.state,
              updatedAt: now,
              firstSeenAt: sql`case when ${trackedAccounts.deletedAt} is null then ${trackedAccounts.firstSeenAt} else excluded.first_seen_at end`,
              deletedAt: null,
            },
          })
          .run();
      }
    });
  }
}
