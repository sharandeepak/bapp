/** Time source. Services take a Clock so tests can fix the time. */
export interface Clock {
  /** Current time as an ISO 8601 UTC string. */
  now(): string;
}

export const systemClock: Clock = {
  now: () => new Date().toISOString(),
};

export function fixedClock(iso: string): Clock {
  return { now: () => iso };
}

/** A clock tests move forward: `set` jumps to a time, `advance` adds milliseconds. */
export type MovableClock = Clock & { set(iso: string): void; advance(ms: number): void };

export function movableClock(iso: string): MovableClock {
  let current = Date.parse(iso);
  return {
    now: () => new Date(current).toISOString(),
    set: (next) => {
      current = Date.parse(next);
    },
    advance: (ms) => {
      current += ms;
    },
  };
}
