import { useState } from 'react';

import { type ActionState, createActionGate } from './action-gate';

export type { ActionState } from './action-gate';

/**
 * Wraps a service write for a button. `run` resolves with the result, or with `undefined` after a
 * failure, which stays in `state` for the screen to show with a retry. Nothing is dropped silently.
 * A call while one is running is ignored and resolves with `undefined`, so a double tap writes once;
 * `isRunning()` tells that apart from a failure before the screen re-renders.
 */
export function useAction<A extends unknown[], R>(action: (...args: A) => Promise<R>) {
  const [state, setState] = useState<ActionState>({ status: 'idle' });
  // One gate for the component's life: the guard must hold across renders.
  const [gate] = useState(() => createActionGate(setState));

  const run = (...args: A): Promise<R | undefined> => gate.run(() => action(...args));
  const reset = () => setState({ status: 'idle' });

  return { run, state, reset, isRunning: gate.isRunning };
}
