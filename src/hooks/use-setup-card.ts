import { useState } from 'react';

import type { AppEvent } from '@/services/events';
import type { SetupTask } from '@/services/setup-card';

import { useAction } from './use-action';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { SetupTask } from '@/services/setup-card';

const onMailboxes = (event: AppEvent) => event.type === 'mailboxes-changed';

/** Home's Finish setup card: what is left, `run` to turn one on, `hide` to close it for good. */
export function useSetupCard() {
  const { setupCard, haptics } = useServices();
  const { state } = useServiceQuery('setup-card', (s) => s.setupCard.tasks(), { foreground: true, events: onMailboxes, settingKeys: ['setupHidden', 'smsEnabled'] });
  const [isBlocked, setBlocked] = useState(false);
  const running = useAction(async (task: SetupTask) => setBlocked((await setupCard.run(task)) === 'blocked'));
  const hiding = useAction(() => setupCard.hide());
  const failed = running.state.status === 'error' ? running.state.error : hiding.state.status === 'error' ? hiding.state.error : null;

  return {
    // Nothing shows until it is known, and a failed check shows nothing: Settings has every row too.
    tasks: state.status === 'ready' ? state.data : [],
    /** Android no longer shows the SMS dialog, so App info opened instead. */
    isBlocked,
    busy: running.state.status === 'running',
    error: failed?.message ?? null,
    run: (task: SetupTask) => {
      void haptics.impact('light');
      void running.run(task);
    },
    hide: () => {
      void haptics.impact('light');
      void hiding.run();
    },
  };
}
