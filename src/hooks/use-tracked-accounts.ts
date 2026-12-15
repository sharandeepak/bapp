import { useEffect, useState } from 'react';

import type { AppEvent } from '@/services/events';
import { trackedAccountsSection, type AccountAnswer, type AccountRow, type TrackedAccountsSectionView } from '@/services/tracked-accounts';
import type { AccountKey } from '@/types/accounts';

import { useAction } from './use-action';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

const onAccountsChange = (event: AppEvent) => event.type === 'accounts-changed';
const keyOf = (a: AccountKey) => `${a.bankId}:${a.last4}`;

export type { TrackedAccountRowView, TrackedAccountsSectionView } from '@/services/tracked-accounts';

/**
 * Settings > Payment detection, tracked accounts (story 22): every account with Track or Ignore.
 * `setState` resolves undefined after a failure, kept in `saveState`.
 */
export function useTrackedAccounts() {
  const { trackedAccounts } = useServices();
  const query = useServiceQuery<TrackedAccountsSectionView>('tracked-accounts', async (services) => trackedAccountsSection(await services.trackedAccounts.view()), {
    events: onAccountsChange,
    settingKeys: ['trackedAccountsPicked'],
  });
  const save = useAction((account: AccountKey, state: 'tracked' | 'ignored') => trackedAccounts.setState(account, state));
  return { state: query.state, retry: query.retry, setState: save.run, saveState: save.state };
}

/**
 * Settings: "New account found. Track its debits?" for each account waiting for an answer, until
 * answered (story 21). `answer` places or drops its held debits; it resolves true, or undefined
 * after a failure (kept in `answerState`) or while another answer runs (`isAnswering`).
 */
export function useAccountQuestions() {
  const { trackedAccounts } = useServices();
  const query = useServiceQuery<AccountRow[]>('account-questions', (services) => services.trackedAccounts.undecided(), {
    events: onAccountsChange,
    settingKeys: ['trackedAccountsPicked'],
  });
  const answer = useAction(async (account: AccountKey, state: 'tracked' | 'ignored') => {
    await trackedAccounts.setState(account, state);
    return true as const;
  });
  return { state: query.state, retry: query.retry, answer: answer.run, answerState: answer.state, isAnswering: answer.isRunning };
}

/**
 * App-wide: answers Track or Ignore tapped on a new-account notification (story 17). `error` is
 * set when an answer could not be saved; `retry` saves it again.
 */
export function useNotificationAnswers() {
  const { trackedAccounts } = useServices();
  const [failed, setFailed] = useState<{ error: Error; answer: AccountAnswer } | null>(null);
  useEffect(() => trackedAccounts.listenForAnswers((error, answer) => setFailed({ error, answer })), [trackedAccounts]);
  const retry = () => {
    if (!failed) return;
    const { bankId, last4, state } = failed.answer;
    setFailed(null);
    trackedAccounts.setState({ bankId, last4 }, state).catch((error: unknown) => setFailed({ error: error instanceof Error ? error : new Error(String(error)), answer: failed.answer }));
  };
  return { error: failed?.error ?? null, retry };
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
