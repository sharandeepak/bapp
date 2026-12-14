// The in-flight guard behind `useAction`, kept free of React so its rules run in a case table.

export type ActionState = { status: 'idle' } | { status: 'running' } | { status: 'error'; error: Error };

export const toError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/**
 * Runs one task at a time and reports each state change to `onState`. A call while a task is
 * running is ignored and resolves with `undefined` without touching the state, so a double tap
 * makes one write. A failure resolves with `undefined` and reports the error state.
 */
export function createActionGate(onState: (state: ActionState) => void) {
  let running = false;

  const run = async <R>(task: () => Promise<R>): Promise<R | undefined> => {
    if (running) return undefined;
    running = true;
    onState({ status: 'running' });
    try {
      const result = await task();
      onState({ status: 'idle' });
      return result;
    } catch (error) {
      onState({ status: 'error', error: toError(error) });
      return undefined;
    } finally {
      running = false;
    }
  };

  /** True from the first call until its task settles. Read it to tell an ignored tap from a failure. */
  const isRunning = () => running;

  return { run, isRunning };
}
