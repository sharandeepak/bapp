import { useEffect, useEffectEvent, useState } from 'react';

import type { Services } from '@/services';
import type { AppEvent } from '@/services/events';

import { useAppEvents } from './use-app-events';
import { useServices } from './use-services';

export type QueryState<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; error: Error };

export const toError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/**
 * Loads data from a service and re-reads it when `reloadOn` matches an app event.
 * A reload keeps the last data on screen until the new read lands. `key` restarts the read when inputs change.
 */
export function useServiceQuery<T>(key: string, load: (services: Services) => Promise<T>, reloadOn: (event: AppEvent) => boolean) {
  const services = useServices();
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<QueryState<T>>({ status: 'loading' });
  const read = useEffectEvent(() => load(services));

  useEffect(() => {
    let active = true;
    read().then(
      (data) => active && setState({ status: 'ready', data }),
      (error: unknown) => active && setState({ status: 'error', error: toError(error) }),
    );
    return () => {
      active = false;
    };
  }, [key, version]);

  useAppEvents((event) => {
    if (reloadOn(event)) setVersion((n) => n + 1);
  });

  const retry = () => {
    setState({ status: 'loading' });
    setVersion((n) => n + 1);
  };

  return { state, retry };
}

/** Reload on any ledger or wallet write. */
export const onLedgerChange = (event: AppEvent) => event.type === 'entries-changed' || event.type === 'wallets-changed' || event.type === 'payment-confirmed';
