/** Makes UUID keys on the device (SPEC.md section 3). Services take one so tests get fixed ids. */
export interface IdGenerator {
  next(): string;
}

/** Test ids: "id-1", "id-2", ... */
export function sequentialIds(prefix = 'id'): IdGenerator {
  let n = 0;
  return { next: () => `${prefix}-${++n}` };
}
