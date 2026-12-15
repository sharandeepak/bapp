import type { AppEvent } from '@/services/events';
import type { FasterEmailView } from '@/services/gmail-trigger';

import { useAction } from './use-action';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { FasterEmailView } from '@/services/gmail-trigger';

const onMailboxesChange = (event: AppEvent) => event.type === 'mailboxes-changed';

/**
 * Ticket 17, "Faster email detection" in onboarding and Settings > Payment detection: whether it
 * shows and is on, and whether it still needs Notification access. Re-read on return from
 * Android's settings, on the setting and when mailboxes change.
 */
export function useFasterEmail() {
  const { fasterEmail, paymentDetection, haptics } = useServices();
  const { state, retry } = useServiceQuery<FasterEmailView>('faster-email', (s) => s.fasterEmail.view(), {
    foreground: true,
    settingKeys: ['emailFaster'],
    events: onMailboxesChange,
  });
  const toggle = useAction(async (on: boolean) => {
    await fasterEmail.setOn(on);
    void haptics.selection();
  });
  const opener = useAction(async () => {
    void haptics.impact('light');
    await paymentDetection.openNotificationAccess();
  });
  return {
    state,
    retry,
    setOn: (on: boolean) => void toggle.run(on),
    toggleState: toggle.state,
    openAccess: () => void opener.run(),
    openState: opener.state,
  };
}
