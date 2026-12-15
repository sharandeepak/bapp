import { refreshMessage } from './refresh-message';

const some = (n: number) => Array.from({ length: n }, () => ({}));
const result = (confirmed: number, added: number, unassigned: number, paused: string | null = null) => ({ paused, scan: { confirmed: some(confirmed), added: some(added), unassigned: some(unassigned) } });

describe('refreshMessage', () => {
  it.each<{ case: string; input: ReturnType<typeof result>; expected: string | null }>([
    { case: 'nothing new', input: result(0, 0, 0), expected: 'Up to date.' },
    { case: 'one confirmed', input: result(1, 0, 0), expected: '1 new payment found.' },
    { case: 'one placed by a card or brand', input: result(0, 1, 0), expected: '1 new payment found.' },
    { case: 'one sent to To review', input: result(0, 0, 1), expected: '1 new payment found.' },
    { case: 'three across all kinds', input: result(1, 1, 1), expected: '3 new payments found.' },
    { case: 'paused has its own toast', input: result(0, 0, 0, 'Paused: daily limit reached'), expected: null },
  ])('$case', ({ input, expected }) => {
    expect(refreshMessage(input)).toBe(expected);
  });
});
