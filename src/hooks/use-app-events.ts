import { useEffect, useEffectEvent } from 'react';

import type { AppEvent } from '@/services/events';

import { useServices } from './use-services';

/** Calls `onEvent` for every app event while the component is mounted. */
export function useAppEvents(onEvent: (event: AppEvent) => void): void {
  const { events } = useServices();
  const handle = useEffectEvent(onEvent);
  useEffect(() => events.subscribe((event) => handle(event)), [events]);
}
