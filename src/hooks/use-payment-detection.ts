import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { Services } from '@/services';
import type { SettingKey, UpiAppId, UpiNotifAnswer } from '@/types/settings';

import { useAction } from './use-action';
import { type QueryState, toError } from './use-service-query';
import { useServices } from './use-services';

export type { AppRowView, DetectionView, DetectionWarning, StatusPill } from '@/services/detection-view';
export type { SetupRow } from '@/services/setup-summary';

/**
 * Reads device state for payment detection. Re-reads when the app returns from an Android
 * settings page (AppState `active`) and when one of `settingKeys` is saved. `key` restarts the read.
 */
export function useDeviceQuery<T>(key: string, load: (services: Services) => Promise<T>, settingKeys: readonly SettingKey[] = []) {
  const services = useServices();
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<QueryState<T>>({ status: 'loading' });
  const read = useEffectEvent(() => load(services));
  const watches = useEffectEvent((changed: SettingKey) => settingKeys.includes(changed));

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

  useEffect(() => {
    const bump = () => setVersion((n) => n + 1);
    const appState = AppState.addEventListener('change', (next) => next === 'active' && bump());
    const unsubscribe = services.settings.subscribe((changed) => watches(changed) && bump());
    return () => {
      appState.remove();
      unsubscribe();
    };
  }, [services]);

  const retry = () => {
    setState({ status: 'loading' });
    setVersion((n) => n + 1);
  };

  return { state, retry };
}

/**
 * "Open settings" for one UPI app, then "Are <app> notifications on now?" when you come back
 * (design `sh.appnotif`). `asking` is the app the sheet asks about, or null when it is closed.
 * Answers save at once; the service fires the success or warning haptic.
 */
export function useAppNotifCheck() {
  const { paymentDetection, haptics } = useServices();
  const [asking, setAsking] = useState<UpiAppId | null>(null);
  const opened = useRef<UpiAppId | null>(null);
  const saving = useAction(async (app: UpiAppId, answer: UpiNotifAnswer) => {
    await paymentDetection.answerApp(app, answer);
    return true;
  });

  useEffect(() => {
    const appState = AppState.addEventListener('change', (next) => {
      if (next !== 'active' || opened.current === null) return;
      setAsking(opened.current);
      opened.current = null;
    });
    return () => appState.remove();
  }, []);

  const opening = useAction(async (app: UpiAppId) => {
    try {
      await paymentDetection.openAppNotificationSettings(app);
    } catch (error) {
      // The page did not open, so there is nothing to ask about on return. The error stays in `openState`.
      opened.current = null;
      throw error;
    }
  });

  const open = async (app: UpiAppId) => {
    void haptics.impact('light');
    setAsking(null);
    opened.current = app;
    await opening.run(app);
  };

  const answer = async (value: UpiNotifAnswer) => {
    if (asking === null) return;
    // A failed save keeps the sheet open with the error, so the answer is never dropped.
    if (await saving.run(asking, value)) setAsking(null);
  };

  return {
    asking,
    open,
    answer,
    /** "Open settings again": closes the sheet and asks again on return. */
    again: () => (asking ? open(asking) : undefined),
    dismiss: () => setAsking(null),
    saveState: saving.state,
    /** "Open settings" that failed to open the app's page, with the reason to show. */
    openState: opening.state,
  };
}

/** Settings > Payment detection (SPEC.md section 8): sources, per-app rows and the paused-reader warning. */
export function usePaymentDetection() {
  const { paymentDetection, haptics } = useServices();
  const { state, retry } = useDeviceQuery(
    'payment-detection',
    // Coming back from Notification access turns "Read payment notifications" on when granted.
    async (s) => {
      await s.paymentDetection.syncNotificationAccess();
      return s.paymentDetection.detection();
    }, ['upiApps', 'upiNotifAnswers', 'notificationsEnabled']);
  const check = useAppNotifCheck();
  const opener = useAction(async (open: () => Promise<void>) => {
    void haptics.impact('light');
    await open();
  });

  return {
    state,
    retry,
    check,
    openerState: opener.state,
    openAccess: () => void opener.run(() => paymentDetection.openNotificationAccess()),
    openOverlay: () => void opener.run(() => paymentDetection.openOverlaySettings()),
    openBattery: () => void opener.run(() => paymentDetection.openBatterySettings()),
  };
}
