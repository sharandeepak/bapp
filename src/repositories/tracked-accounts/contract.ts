// Shared case tables for every TrackedAccountsRepository. SPEC.md section 3, `tracked_accounts`.
import type { TrackedAccount } from '@/types/accounts';

import type { AccountStateChange, TrackedAccountsRepository } from './index';

const T1 = '2026-12-01T04:30:00.000Z';
const T2 = '2026-12-02T04:30:00.000Z';

type Write = { kind: 'seen'; accounts: { bankId: string; last4: string }[]; at: string } | { kind: 'set'; changes: AccountStateChange[]; at: string };

export function describeTrackedAccountsContract(name: string, make: () => Promise<TrackedAccountsRepository>) {
  describe(name, () => {
    // SPEC.md section 8, Reset app: every account is deleted, and a seen account comes back undecided.
    it('clear deletes every account', async () => {
      const repo = await make();
      await repo.setStates([{ bankId: 'hdfc', last4: '1234', state: 'tracked' }, { bankId: 'sbi', last4: '1111', state: 'ignored' }], T1);
      await repo.clear();
      expect(await repo.list()).toEqual([]);
      await repo.noteSeen([{ bankId: 'hdfc', last4: '1234' }], T2);
      expect(await repo.list()).toEqual([{ bankId: 'hdfc', last4: '1234', state: 'undecided', firstSeenAt: T2 }]);
    });

    it.each<{ case: string; writes: Write[]; expected: TrackedAccount[] }>([
      { case: 'empty', writes: [], expected: [] },
      {
        case: 'a seen account is saved undecided',
        writes: [{ kind: 'seen', accounts: [{ bankId: 'hdfc', last4: '1234' }], at: T1 }],
        expected: [{ bankId: 'hdfc', last4: '1234', state: 'undecided', firstSeenAt: T1 }],
      },
      {
        case: 'seen twice keeps the first time',
        writes: [{ kind: 'seen', accounts: [{ bankId: 'hdfc', last4: '1234' }], at: T1 }, { kind: 'seen', accounts: [{ bankId: 'hdfc', last4: '1234' }], at: T2 }],
        expected: [{ bankId: 'hdfc', last4: '1234', state: 'undecided', firstSeenAt: T1 }],
      },
      {
        case: 'the same account twice in one write is one row',
        writes: [{ kind: 'seen', accounts: [{ bankId: 'hdfc', last4: '1234' }, { bankId: 'hdfc', last4: '1234' }], at: T1 }],
        expected: [{ bankId: 'hdfc', last4: '1234', state: 'undecided', firstSeenAt: T1 }],
      },
      {
        case: 'seen again after a pick keeps the pick',
        writes: [
          { kind: 'seen', accounts: [{ bankId: 'hdfc', last4: '1234' }], at: T1 },
          { kind: 'set', changes: [{ bankId: 'hdfc', last4: '1234', state: 'ignored' }], at: T1 },
          { kind: 'seen', accounts: [{ bankId: 'hdfc', last4: '1234' }], at: T2 },
        ],
        expected: [{ bankId: 'hdfc', last4: '1234', state: 'ignored', firstSeenAt: T1 }],
      },
      {
        case: 'set changes state and keeps the first time',
        writes: [
          { kind: 'seen', accounts: [{ bankId: 'hdfc', last4: '1234' }, { bankId: 'hdfc', last4: '5678' }], at: T1 },
          { kind: 'set', changes: [{ bankId: 'hdfc', last4: '1234', state: 'tracked' }, { bankId: 'hdfc', last4: '5678', state: 'ignored' }], at: T2 },
        ],
        expected: [
          { bankId: 'hdfc', last4: '1234', state: 'tracked', firstSeenAt: T1 },
          { bankId: 'hdfc', last4: '5678', state: 'ignored', firstSeenAt: T1 },
        ],
      },
      {
        case: 'set saves an account not seen before',
        writes: [{ kind: 'set', changes: [{ bankId: 'sbi', last4: '1111', state: 'tracked' }], at: T2 }],
        expected: [{ bankId: 'sbi', last4: '1111', state: 'tracked', firstSeenAt: T2 }],
      },
      {
        case: 'same last four at two banks are two accounts, sorted by bank then digits',
        writes: [{ kind: 'seen', accounts: [{ bankId: 'sbi', last4: '1234' }, { bankId: 'hdfc', last4: '9999' }, { bankId: 'hdfc', last4: '1234' }], at: T1 }],
        expected: [
          { bankId: 'hdfc', last4: '1234', state: 'undecided', firstSeenAt: T1 },
          { bankId: 'hdfc', last4: '9999', state: 'undecided', firstSeenAt: T1 },
          { bankId: 'sbi', last4: '1234', state: 'undecided', firstSeenAt: T1 },
        ],
      },
      {
        case: 'the same account twice in one set: the last state wins',
        writes: [{ kind: 'set', changes: [{ bankId: 'hdfc', last4: '1234', state: 'tracked' }, { bankId: 'hdfc', last4: '1234', state: 'ignored' }], at: T1 }],
        expected: [{ bankId: 'hdfc', last4: '1234', state: 'ignored', firstSeenAt: T1 }],
      },
      { case: 'nothing seen writes nothing', writes: [{ kind: 'seen', accounts: [], at: T1 }, { kind: 'set', changes: [], at: T1 }], expected: [] },
    ])('$case', async ({ writes, expected }) => {
      const repo = await make();
      for (const w of writes) {
        if (w.kind === 'seen') await repo.noteSeen(w.accounts, w.at);
        else await repo.setStates(w.changes, w.at);
      }
      expect(await repo.list()).toEqual(expected);
    });
  });
}
