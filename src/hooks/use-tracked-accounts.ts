import { useState } from 'react';

import type { AppEvent } from '@/services/events';
import type { AccountRow, TrackedAccountsView } from '@/services/tracked-accounts';
import type { AccountKey, TrackedAccountState } from '@/types/accounts';

import { useAction } from './use-action';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

const onAccountsChange = (event: AppEvent) => event.type === 'accounts-changed';
const keyOf = (a: AccountKey) => `${a.bankId}:${a.last4}`;

/** The line under an account in Settings, after the pick. */
const STATE_LINE: Record<TrackedAccountState, string> = {
  tracked: 'Tracked: its debits count',
  ignored: 'Ignored: its debits are dropped',
  undecided: 'Not answered: its debits wait',
};

/** One account in Settings: its line, and the states you can move it to (none before the pick). */
export type TrackedAccountRowView = AccountRow & { line: string; actions: ('tracked' | 'ignored')[] };

/** Settings > Payment detection, tracked accounts. `askPick`: the pick row shows. `empty`: picked, no account seen. */
export type TrackedAccountsSectionView = { askPick: boolean; empty: boolean; accounts: TrackedAccountRowView[] };

function sectionView({ picked, accounts }: TrackedAccountsView): TrackedAccountsSectionView {
  return {
    askPick: !picked,
    empty: picked && accounts.length === 0,
    accounts: accounts.map((a) => ({
      ...a,
      line: picked ? STATE_LINE[a.state] : 'Counts until you pick',
      actions: picked ? (['tracked', 'ignored'] as const).filter((s) => s !== a.state) : [],
    })),
  };
}

/**
 * Settings > Payment detection, tracked accounts (story 22): every account with Track or Ignore.
 * `setState` resolves undefined after a failure, kept in `saveState`.
 */
export function useTrackedAccounts() {
  const { trackedAccounts } = useServices();
  const query = useServiceQuery<TrackedAccountsSectionView>('tracked-accounts', async (services) => sectionView(await services.trackedAccounts.view()), {
    events: onAccountsChange,
    settingKeys: ['trackedAccountsPicked'],
  });
  const save = useAction((account: AccountKey, state: 'tracked' | 'ignored') => trackedAccounts.setState(account, state));
  return { state: query.state, retry: query.retry, setState: save.run, saveState: save.state };
}

/** Home: ask "Pick the accounts to track" once, while you have not picked and an account was found. */
export function usePickPrompt() {
  const query = useServiceQuery<boolean>('pick-needed', (services) => services.trackedAccounts.pickNeeded(), {
    events: onAccountsChange,
    settingKeys: ['trackedAccountsPicked', 'smsEnabled'],
    foreground: true,
  });
  return query.state.status === 'ready' && query.state.data;
}

/**
 * "Pick the accounts to track" (stories 14 and 24): the accounts found, all ticked at first, since
 * every account counts until you pick. `save` tracks the ticked ones and ignores the rest of the
 * list shown; it resolves true, or undefined after a failure (kept in `saveState`).
 */
export function usePickAccounts() {
  const { trackedAccounts } = useServices();
  const query = useServiceQuery<AccountRow[]>('pick-list', (services) => services.trackedAccounts.pickList());
  // Unticked keys: a new account shown later starts ticked.
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const accounts = query.state.status === 'ready' ? query.state.data : [];
  const save = useAction(async () => {
    await trackedAccounts.pick(accounts.filter((a) => !unticked.has(keyOf(a))), accounts);
    return true as const;
  });

  return {
    state: query.state,
    retry: query.retry,
    isTicked: (a: AccountKey) => !unticked.has(keyOf(a)),
    setTicked: (a: AccountKey, ticked: boolean) =>
      setUnticked((prev) => {
        const next = new Set(prev);
        if (ticked) next.delete(keyOf(a));
        else next.add(keyOf(a));
        return next;
      }),
    /** No account ticked: every debit naming an account would be dropped. */
    noneTicked: accounts.length > 0 && accounts.every((a) => unticked.has(keyOf(a))),
    save: save.run,
    saveState: save.state,
  };
}
