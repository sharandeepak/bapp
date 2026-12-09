import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { nextResetStep, type ExportResult, type ResetStep } from '@/services/data-service';
import { cardRowView, smsRowView, walletCountLabels } from '@/services/settings-view';
import type { CardAccess } from '@/types/payments';
import type { SettingKey, Settings } from '@/types/settings';

import { type ActionState, useAction } from './use-action';
import { onLedgerChange, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';
import { useSetting } from './use-setting';
import { useSmsPermission } from './use-sms-permission';

export { AUTO_CONFIRM_LABEL, CREDIT_DAY_LABEL, HOLDS_NO_MONEY_LABEL } from '@/services/settings-view';
export type { CardRowView, SmsRowView } from '@/services/settings-view';

/** About > Version, from app.json. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '1.0.0';

/**
 * Writes one setting through SettingsService (Appearance rows). Fires the selection haptic for
 * the segmented control or toggle (SPEC.md section 9). Screens read values with `useSetting`.
 */
export function useSettingWriter() {
  const { settings, haptics } = useServices();
  const action = useAction(async (key: SettingKey, value: Settings[SettingKey]) => {
    // Haptics fire after the write, so turning haptics on gives a tap and turning it off gives none.
    await settings.set(key, value);
    void haptics.selection();
  });
  const run = <K extends SettingKey>(key: K, value: Settings[K]) => action.run(key, value);
  return { run, state: action.state, reset: action.reset };
}

/** Wallets section: "Manage wallets" count and "Archived" label. `data`: `{ active, archived }`. */
export function useWalletCounts() {
  return useServiceQuery(
    'wallet-counts',
    async (s) => walletCountLabels(await s.wallets.list({ includeArchived: true })),
    onLedgerChange,
  );
}

export type SmsRowState = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; view: ReturnType<typeof smsRowView> };

/**
 * Payments > Read bank SMS (SPEC.md section 8 and 10). Turning it on asks for READ_SMS when the
 * system has not allowed it yet; the request turns the setting on when granted.
 */
export function useSmsSetting() {
  const { state: permission, request, retry: retryPermission } = useSmsPermission();
  const { state: enabled, retry: retryEnabled } = useSetting('smsEnabled');
  const writer = useSettingWriter();
  const { haptics } = useServices();

  let state: SmsRowState = { status: 'loading' };
  if (permission.status === 'error') state = { status: 'error', error: permission.error };
  else if (enabled.status === 'error') state = { status: 'error', error: enabled.error };
  else if (permission.status === 'ready' && enabled.status === 'ready') state = { status: 'ready', view: smsRowView(permission.permission, enabled.value) };

  const setOn = async (on: boolean) => {
    if (state.status !== 'ready' || state.view.disabled) return;
    if (on && state.view.needsPermission) {
      void haptics.selection();
      await request().catch(() => undefined);
      return;
    }
    await writer.run('smsEnabled', on);
  };

  /** Checks the permission and reads the setting again after an error. */
  const retry = () => {
    retryPermission();
    retryEnabled();
  };

  return { state, setOn, retry, writeState: writer.state };
}

export type CardRowState = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; view: ReturnType<typeof cardRowView> };

/**
 * Payments > Payment cards (SPEC.md section 5 and 10). `request` asks for SMS receive permission,
 * then opens the "Display over other apps" page. Re-checks when the app returns from system settings.
 */
export function useCardSetting() {
  const { sms, haptics } = useServices();
  const { state: enabled } = useSetting('smsEnabled');
  const [access, setAccess] = useState<{ status: 'loading' } | { status: 'ready'; value: CardAccess } | { status: 'error'; error: Error }>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const check = () =>
      sms
        .cardAccess()
        .then((value) => active && setAccess({ status: 'ready', value }))
        .catch((error: Error) => active && setAccess({ status: 'error', error }));
    check();
    const appState = AppState.addEventListener('change', (next) => next === 'active' && check());
    return () => {
      active = false;
      appState.remove();
    };
  }, [sms, attempt]);

  let state: CardRowState = { status: 'loading' };
  if (access.status === 'error') state = { status: 'error', error: access.error };
  else if (enabled.status === 'error') state = { status: 'error', error: enabled.error };
  else if (access.status === 'ready' && enabled.status === 'ready') state = { status: 'ready', view: cardRowView(access.value, enabled.value) };

  const request = async () => {
    if (state.status !== 'ready' || !state.view.actionable) return;
    void haptics.selection();
    try {
      setAccess({ status: 'ready', value: await sms.requestCardAccess() });
    } catch (error) {
      setAccess({ status: 'error', error: error as Error });
    }
  };

  /** Checks the permissions again after an error. */
  const retry = () => {
    setAccess({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  return { state, request, retry };
}

/** Data > Export (SPEC.md section 8). Success haptic when the file is ready, error haptic on failure. */
export function useExport() {
  const { data, haptics } = useServices();
  const [result, setResult] = useState<ExportResult | null>(null);
  const action = useAction(async () => {
    try {
      const done = await data.exportJson();
      setResult(done);
      void haptics.notify('success');
      return done;
    } catch (error) {
      void haptics.notify('error');
      throw error;
    }
  });
  return { run: action.run, state: action.state, result, clear: () => setResult(null) };
}

export type ResetState = { step: ResetStep; action: ActionState };

/**
 * Data > Reset app with a two-step confirm. `start` opens the first question, `confirm` moves to
 * the last one and then resets. The reset fires the heavy impact; the app then lands on onboarding.
 */
export function useResetApp() {
  const { data, haptics } = useServices();
  const [step, setStep] = useState<ResetStep>('idle');
  const action = useAction(async () => {
    await data.reset();
    return true;
  });

  const start = () => {
    action.reset();
    setStep((s) => nextResetStep(s, 'start'));
  };
  const cancel = () => {
    action.reset();
    setStep((s) => nextResetStep(s, 'cancel'));
  };
  const confirm = async () => {
    if (step === 'confirm') {
      void haptics.selection();
      setStep(nextResetStep(step, 'continue'));
      return;
    }
    if (step !== 'final' || action.state.status === 'running') return;
    void haptics.impact('heavy');
    // On success the root layout swaps to onboarding. On failure the last question stays with the error.
    if (await action.run()) setStep('idle');
    else void haptics.notify('error');
  };

  return { state: { step, action: action.state } satisfies ResetState, start, cancel, confirm };
}
