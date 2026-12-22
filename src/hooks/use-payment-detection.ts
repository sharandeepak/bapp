import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { NOTIFICATION_READING } from '@/lib/features';
import type { UpiAppId, UpiNotifAnswer } from '@/types/settings';

import { useAction } from './use-action';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { AppRowView, DetectionView, DetectionWarning, StatusPill } from '@/services/detection-view';
export type { SetupRow } from '@/services/setup-summary';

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
    // A second tap while a page is opening would ask about the wrong app on return.
    if (opening.isRunning()) return;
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
  const { state, retry } = useServiceQuery(
    'payment-detection',
    // Coming back from Notification access turns "Read payment notifications" on when granted (off: SPEC.md D25).
    async (s) => {
      if (NOTIFICATION_READING) await s.paymentDetection.syncNotificationAccess();
      return s.paymentDetection.detection();
    },
    // Re-read on return from an Android settings page and when a watched setting is saved.
    { foreground: true, settingKeys: ['upiApps', 'upiNotifAnswers', 'notificationsEnabled'] },
  );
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
