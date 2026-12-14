import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { AppEvent } from '@/services/events';
import type { MailStatusView } from '@/services/mail-status-view';

import { useAction } from './use-action';
import { toError, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { MailboxStatusRow, MailStatusView } from '@/services/mail-status-view';

/**
 * .scratch/bank-email/spec.md, fetch triggers in the foreground: app open on start and on each
 * return, and a pending payment's follow-ups while bapp stays open. The service decides what runs;
 * this hook only keeps one timer at `mailSync.nextDue()`. Leaving the foreground hands the
 * follow-ups and the schedule to the background wakes (ticket 15). Mount once in the root layout. A
 * failed fetch, or a wake that could not be held, is kept in `error` for the banner.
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
      else if (next === 'background') report(mailSync.left());
    });
    return () => {
      active = false;
      unsubscribe();
      appState.remove();
      if (timer) clearTimeout(timer);
      // Unmounted: no banner is left to show a failure, and the next leave or open tries again.
      mailSync.left().catch(() => undefined);
    };
  }, [mailSync, attempt]);

  return { error, retry: () => setAttempt((n) => n + 1) };
}

const onMailboxesChange = (event: AppEvent) => event.type === 'mailboxes-changed';

/**
 * Settings > Payment detection and onboarding, Bank email: each mailbox's last fetch or
 * "Gmail disconnected", why fetching is paused, whether Connect Gmail shows, and the supported banks.
 */
export function useMailStatus() {
  return useServiceQuery<MailStatusView>('mail-status', (s) => s.mailSync.status(), { foreground: true, settingKeys: ['mailFetch'], events: onMailboxesChange });
}

/**
 * Connect Gmail, Reconnect and Remove (SPEC.md section 5, connected mailboxes). Connect and
 * Reconnect show Google's screens and resolve null when you close them. Each resolves undefined after
 * a failure, kept in `state` for the screen; one runs at a time.
 */
export function useMailboxActions() {
  const { mailSync } = useServices();
  const action = useAction(async (kind: 'connect' | 'reconnect' | 'remove', mailboxId?: string) => {
    if (kind === 'connect') return mailSync.connect();
    if (mailboxId === undefined) return null;
    if (kind === 'reconnect') return mailSync.reconnect(mailboxId);
    await mailSync.remove(mailboxId);
    return null;
  });
  return {
    connect: () => action.run('connect'),
    reconnect: (mailboxId: string) => action.run('reconnect', mailboxId),
    remove: (mailboxId: string) => action.run('remove', mailboxId),
    state: action.state,
    reset: action.reset,
    isRunning: action.isRunning,
  };
}
