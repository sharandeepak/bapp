import { useState } from 'react';

import type { NotificationSample } from '@/types/signals';

import { useAction } from './use-action';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';
import { useSetting } from './use-setting';

/**
 * Settings > Payment detection, "Save notification samples" (story 28): the switch, the saved
 * samples (last 20, digits masked, newest first) and Share. Turning it off clears the samples.
 * `share` resolves the share result, or undefined after a failure (kept in `shareState`).
 */
export function useNotificationSamples() {
  const { paymentDetection } = useServices();
  const enabled = useSetting('notificationSamples');
  // Samples change on the phone without an app event; a toggle or share re-reads them.
  const [version, setVersion] = useState(0);
  const samples = useServiceQuery<NotificationSample[]>(`samples-${version}`, (services) => services.paymentDetection.notificationSamples());
  const toggle = useAction(async (on: boolean) => {
    await paymentDetection.setNotificationSamples(on);
    setVersion((n) => n + 1);
  });
  const share = useAction(() => paymentDetection.shareNotificationSamples());

  return {
    /** The switch value. */
    enabled: enabled.state,
    samples: samples.state,
    /** Re-reads the samples, for pull to refresh or on screen focus. */
    refresh: () => setVersion((n) => n + 1),
    setEnabled: toggle.run,
    toggleState: toggle.state,
    share: share.run,
    shareState: share.state,
  };
}
