import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { MailStatusView } from '@/services/mail-status-view';

import { toError, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { MailboxStatusRow, MailStatusView } from '@/services/mail-status-view';

/**
 * .scratch/bank-email/spec.md, fetch triggers in the foreground: app open on start and on each
 * return, and a pending payment's follow-ups while bapp stays open. The service decides what runs;
 * this hook only keeps one timer at `mailSync.nextDue()`. Leaving the foreground stops the
 * follow-ups. Mount once in the root layout. A failed fetch is kept in `error` for the banner.
 */
export function useMailFetchTriggers(): { error: Error | null; retry: () => void } {
  const { mailSync } = useServices();
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const report = (run: Promise<void>) =>
      void run.then(
        () => active && setError(null),
        (failure: unknown) => active && setError(toError(failure)),
      );
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      const next = mailSync.nextDue();
      if (next !== null) timer = setTimeout(() => report(mailSync.due()), Math.max(0, Date.parse(next) - Date.now()));
    };
    const unsubscribe = mailSync.subscribeDue(schedule);
    report(mailSync.opened());
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') report(mailSync.opened());
      else if (next === 'background') mailSync.left();
    });
    return () => {
      active = false;
      unsubscribe();
      appState.remove();
      if (timer) clearTimeout(timer);
      mailSync.left();
    };
  }, [mailSync, attempt]);

  return { error, retry: () => setAttempt((n) => n + 1) };
}

/** Settings > Payment detection, Bank email: each mailbox's last fetch and why fetching is paused. */
export function useMailStatus() {
  return useServiceQuery<MailStatusView>('mail-status', (s) => s.mailSync.status(), { foreground: true, settingKeys: ['mailFetch'] });
}
