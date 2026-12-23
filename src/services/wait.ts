/** Resolves after `ms`, or as soon as `stop` fires. Tests pass one that moves a movable clock. */
export type Wait = (ms: number, stop: AbortSignal) => Promise<void>;

export const timerWait: Wait = (ms, stop) =>
  new Promise((resolve) => {
    if (stop.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      stop.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    stop.addEventListener('abort', done);
  });
