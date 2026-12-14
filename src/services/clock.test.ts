import { movableClock } from './clock';

// .scratch/bank-email/spec.md, testing decisions: a clock tests can move forward.
describe('movableClock', () => {
  it.each<{ case: string; moves: (clock: ReturnType<typeof movableClock>) => void; expected: string }>([
    { case: 'starts at the given time', moves: () => undefined, expected: '2026-12-14T05:00:00.000Z' },
    { case: 'advance adds milliseconds', moves: (c) => c.advance(90_000), expected: '2026-12-14T05:01:30.000Z' },
    { case: 'set jumps to a time, earlier or later', moves: (c) => c.set('2026-12-01T00:00:00.000Z'), expected: '2026-12-01T00:00:00.000Z' },
    { case: 'set then advance', moves: (c) => (c.set('2026-12-31T23:59:59.000Z'), c.advance(1_000)), expected: '2027-01-01T00:00:00.000Z' },
  ])('$case', ({ moves, expected }) => {
    const clock = movableClock('2026-12-14T05:00:00.000Z');
    moves(clock);
    expect(clock.now()).toBe(expected);
  });
});
