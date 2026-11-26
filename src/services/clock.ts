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
