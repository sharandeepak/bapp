import { useState } from 'react';

import { toError } from './use-service-query';

export type ActionState = { status: 'idle' } | { status: 'running' } | { status: 'error'; error: Error };

/**
 * Wraps a service write for a button. `run` resolves with the result, or with `undefined` after a
 * failure, which stays in `state` for the screen to show with a retry. Nothing is dropped silently.
 */
export function useAction<A extends unknown[], R>(action: (...args: A) => Promise<R>) {
  const [state, setState] = useState<ActionState>({ status: 'idle' });

  const run = async (...args: A): Promise<R | undefined> => {
    setState({ status: 'running' });
    try {
      const result = await action(...args);
      setState({ status: 'idle' });
      return result;
    } catch (error) {
      setState({ status: 'error', error: toError(error) });
      return undefined;
    }
  };

  const reset = () => setState({ status: 'idle' });

  return { run, state, reset };
}
