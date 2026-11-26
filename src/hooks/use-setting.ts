import { useEffect, useState } from 'react';

import type { SettingKey, Settings } from '@/types/settings';

import { useServices } from './use-services';

type SettingState<K extends SettingKey> =
  | { status: 'loading' }
  | { status: 'ready'; value: Settings[K] }
  | { status: 'error'; error: Error };

/** Reads one setting through SettingsService and follows later changes. Screens call this, never the service. */
export function useSetting<K extends SettingKey>(key: K) {
  const { settings } = useServices();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SettingState<K>>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    const load = () =>
      settings
        .get(key)
        .then((value) => active && setState({ status: 'ready', value }))
        .catch((error: Error) => active && setState({ status: 'error', error }));
    load();
    // Re-read when any screen saves this key, so theme and haptics changes apply at once.
    const unsubscribe = settings.subscribe((changed) => changed === key && load());
    return () => {
      active = false;
      unsubscribe();
    };
  }, [settings, key, attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  return { state, retry };
}
