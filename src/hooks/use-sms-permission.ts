import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { PermissionState } from '@/types/device';

import { useServices } from './use-services';

export type SmsPermissionHookState =
  | { status: 'loading' }
  | { status: 'ready'; permission: PermissionState }
  | { status: 'error'; error: Error };

/**
 * READ_SMS permission for onboarding and Settings (SPEC.md section 10). `request` asks the system
 * and turns "Read bank SMS" on when granted. Re-checks when the app returns from system settings.
 * `unavailable` means web, iOS or Expo Go: show that payments end as "Not verified".
 */
export function useSmsPermission() {
  const { sms } = useServices();
  const [state, setState] = useState<SmsPermissionHookState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const check = () =>
      sms
        .permission()
        .then((permission) => active && setState({ status: 'ready', permission }))
        .catch((error: Error) => active && setState({ status: 'error', error }));
    check();
    const appState = AppState.addEventListener('change', (next) => next === 'active' && check());
    return () => {
      active = false;
      appState.remove();
    };
  }, [sms, attempt]);

  const request = async (): Promise<PermissionState> => {
    try {
      const permission = await sms.requestPermission();
      setState({ status: 'ready', permission });
      return permission;
    } catch (error) {
      setState({ status: 'error', error: error as Error });
      throw error;
    }
  };

  /** Checks the permission again after an error. */
  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  return { state, request, retry };
}
