import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { permissionCardView } from '@/services/settings-view';
import type { PermissionState } from '@/types/device';

import { useServices } from './use-services';

export type PermissionHookState = { status: 'loading' } | { status: 'ready'; permission: PermissionState } | { status: 'error'; error: Error };

/**
 * Camera permission for the onboarding card (SPEC.md section 10). Re-checks when the app returns
 * from system settings. `request` asks the system.
 */
export function useCameraPermission() {
  const { payments } = useServices();
  const [state, setState] = useState<PermissionHookState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    const check = () =>
      payments
        .cameraPermission()
        .then((permission) => active && setState({ status: 'ready', permission }))
        .catch((error: Error) => active && setState({ status: 'error', error }));
    check();
    const appState = AppState.addEventListener('change', (next) => next === 'active' && check());
    return () => {
      active = false;
      appState.remove();
    };
  }, [payments]);

  const request = async () => {
    try {
      setState({ status: 'ready', permission: await payments.requestCameraPermission() });
    } catch (error) {
      setState({ status: 'error', error: error as Error });
    }
  };

  return { state, request };
}

export { permissionCardView };
export type { PermissionCardView } from '@/services/settings-view';
