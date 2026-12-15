import { useEffect, useEffectEvent, useState } from 'react';
import { AppState } from 'react-native';

import type { Services } from '@/services';

import { toError } from './action-gate';
import { type ReloadOn, type ReloadSignal, shouldReload } from './reload-rules';
import { useServices } from './use-services';

export { toError } from './action-gate';
export { onLedgerChange, onReviewChange, type ReloadOn } from './reload-rules';

export type QueryState<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; error: Error };

/**
 * Loads data from a service and reads it again when `reloadOn` matches: an app event, a saved
 * setting key, or a return to the foreground (`reload-rules.ts`). A reload keeps the last data on
 * screen until the new read lands. `key` restarts the read when inputs change.
 *
 * `retry` shows loading and reads again, for an error state. `write` runs a call that returns fresh
 * data, such as a permission request, and shows its result or its error; it rejects on failure.
 */
export function useServiceQuery<T>(key: string, load: (services: Services) => Promise<T>, reloadOn: ReloadOn = {}) {
  const services = useServices();
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<QueryState<T>>({ status: 'loading' });
  const read = useEffectEvent(() => load(services));
  const onSignal = useEffectEvent((signal: ReloadSignal) => {
    if (shouldReload(reloadOn, signal)) setVersion((n) => n + 1);
  });

  useEffect(() => {
    let active = true;
    read().then(
      (data) => active && setState({ status: 'ready', data }),
      (error: unknown) => active && setState({ status: 'error', error: toError(error) }),
    );
    return () => {
      active = false;
    };
  }, [services, key, version]);

  useEffect(() => {
    const offEvents = services.events.subscribe((event) => onSignal({ kind: 'event', event }));
    const offSettings = services.settings.subscribe((changed) => onSignal({ kind: 'setting', key: changed }));
    const appState = AppState.addEventListener('change', (next) => onSignal({ kind: 'app-state', state: next }));
    return () => {
      offEvents();
      offSettings();
      appState.remove();
    };
  }, [services]);

  const retry = () => {
    setState({ status: 'loading' });
    setVersion((n) => n + 1);
  };

  const write = async (call: (services: Services) => Promise<T>): Promise<T> => {
    try {
      const data = await call(services);
      setState({ status: 'ready', data });
      return data;
    } catch (error) {
      setState({ status: 'error', error: toError(error) });
      throw error;
    }
  };

  return { state, retry, write };
}
