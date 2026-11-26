import { useEffect, useState } from 'react';

import type { SettingKey, Settings } from '@/types/settings';

import { useServices } from './use-services';

type SettingState<K extends SettingKey> =
  | { status: 'loading' }
  | { status: 'ready'; value: Settings[K] }
  | { status: 'error'; error: Error };

/** Reads one setting through SettingsService. Screens call this, never the service. */
export function useSetting<K extends SettingKey>(key: K) {
  const { settings } = useServices();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SettingState<K>>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    settings
      .get(key)
      .then((value) => active && setState({ status: 'ready', value }))
      .catch((error: Error) => active && setState({ status: 'error', error }));
    return () => {
      active = false;
    };
  }, [settings, key, attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  return { state, retry };
}
