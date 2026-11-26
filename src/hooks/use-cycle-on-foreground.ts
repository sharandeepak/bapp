import { useEffect, useEffectEvent, useState } from 'react';
import { AppState } from 'react-native';

import { toError } from './use-service-query';
import { useServices } from './use-services';

/**
 * SPEC.md section 2: runs the monthly cycle on start and each time the app returns to the foreground.
 * Mount once in the root layout. A failed run is kept in `error` for an error banner with `retry`
 * (SPEC.md section 12: never drop a write silently); the next foreground also tries again.
 */
export function useCycleOnForeground(): { error: Error | null; retry: () => void } {
  const { cycle } = useServices();
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  const run = useEffectEvent(() => {
    cycle.run().then(
      () => setError(null),
      (failure: unknown) => setError(toError(failure)),
    );
  });

  useEffect(() => {
    run();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') run();
    });
    return () => subscription.remove();
  }, [cycle]);

  useEffect(() => {
    if (attempt > 0) run();
  }, [attempt]);

  return { error, retry: () => setAttempt((n) => n + 1) };
}
