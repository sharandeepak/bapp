import type { BackgroundLogView } from '@/services/background-log';

import { useAction } from './use-action';
import { useServiceQuery } from './use-service-query';

export type { BackgroundLogRow, BackgroundLogView } from '@/services/background-log';

/**
 * Settings > Payment detection > Background checks (ticket 15 follow-up): today's background fetch
 * count and the background log, newest first. Reads again on return to the foreground, because the
 * log grows while bapp is closed. Clear empties it.
 */
export function useBackgroundLog() {
  const { state, retry, write } = useServiceQuery<BackgroundLogView>('background-log', (s) => s.backgroundLog.view(), { foreground: true });
  const clear = useAction(() => write((s) => s.backgroundLog.clear()));
  return { state, retry, clear: clear.run, clearState: clear.state };
}
