import { timerWait } from './wait';

// SPEC.md section 5, bank email: a slow read waits for its next minute, and stops at once when you leave.
describe('timerWait', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it.each<{ case: string; abortAt: number | null; before: number; after: number }>([
    { case: 'ends when the time is up', abortAt: null, before: 999, after: 1000 },
    { case: 'ends as soon as it is told to stop', abortAt: 400, before: 399, after: 400 },
    { case: 'told to stop before it starts: no wait', abortAt: 0, before: -1, after: 0 },
  ])('$case', async ({ abortAt, before, after }) => {
    const stop = new AbortController();
    if (abortAt === 0) stop.abort();
    else if (abortAt !== null) setTimeout(() => stop.abort(), abortAt);
    const ended = jest.fn();
    void timerWait(1000, stop.signal).then(ended);
    if (before >= 0) {
      await jest.advanceTimersByTimeAsync(before);
      expect(ended).not.toHaveBeenCalled();
    }
    await jest.advanceTimersByTimeAsync(after - Math.max(0, before));
    expect(ended).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });
});
