import { deckCardStyle, dragProgress, type DeckCardStyle, type DeckRole } from './wallet-deck';

const round = (s: DeckCardStyle): DeckCardStyle => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round(v * 1e4) / 1e4 + 0])) as DeckCardStyle;
const row = (translateY: number, scale: number, fill: number, opacity: number, body: number, lift: number, zIndex: number): DeckCardStyle => ({ translateY, scale, fill, opacity, body, lift, zIndex });

// SPEC.md section 9, wallet page deck: card style from drag progress.
describe('SPEC.md section 9, wallet page deck: deckCardStyle', () => {
  it.each<{ case: string; role: DeckRole; p: number; reduced?: boolean; expected: DeckCardStyle }>([
    { case: 'rest: current in front', role: 'current', p: 0, expected: row(0, 1, 1, 1, 1, 0, 2) },
    { case: 'rest: next in the peek slot', role: 'next', p: 0, expected: row(-44, 0.92, 0.45, 1, 0, 0, 1) },
    { case: 'rest: previous hidden behind the current card', role: 'previous', p: 0, expected: row(24, 0.94, 1, 0, 1, 0, 0) },
    { case: 'down 0.5: current sinks', role: 'current', p: 0.5, expected: row(12, 0.97, 1, 0.7, 1, 0, 2) },
    { case: 'down 0.5: next halfway, body not yet in', role: 'next', p: 0.5, expected: row(-22, 0.96, 0.725, 1, 0, 0.5, 1) },
    { case: 'down 1: current sunk at 40%', role: 'current', p: 1, expected: row(24, 0.94, 1, 0.4, 1, 0, 2) },
    { case: 'down 1: next in front, above the current card', role: 'next', p: 1, expected: row(0, 1, 1, 1, 1, 1, 3) },
    { case: 'down 0.75: next body half in, still below', role: 'next', p: 0.75, expected: row(-11, 0.98, 0.8625, 1, 0.5, 0.75, 1) },
    { case: 'up 0.5: current rising, body gone', role: 'current', p: -0.5, expected: row(-22, 0.96, 0.725, 1, 0, 0, 2) },
    { case: 'up 0.5: previous rising', role: 'previous', p: -0.5, expected: row(12, 0.97, 1, 0.7, 1, 0.5, 0) },
    { case: 'up 1: current in the peek slot', role: 'current', p: -1, expected: row(-44, 0.92, 0.45, 1, 0, 0, 2) },
    { case: 'up 1: previous in front, above the current card', role: 'previous', p: -1, expected: row(0, 1, 1, 1, 1, 1, 3) },
    { case: 'up 1: old next faded out', role: 'next', p: -1, expected: row(-44, 0.92, 0.45, 0, 0, 0, 1) },
    { case: 'past the threshold clamps to 1', role: 'next', p: 2, expected: row(0, 1, 1, 1, 1, 1, 3) },
    { case: 'reduce motion, rest: next still peeks', role: 'next', p: 0, reduced: true, expected: row(-44, 0.92, 0.45, 1, 0, 0, 1) },
    { case: 'reduce motion, down 0.5: crossfade, no movement', role: 'current', p: 0.5, reduced: true, expected: row(0, 1, 1, 0.5, 1, 0, 2) },
    { case: 'reduce motion, down 0.5: next fades in at the front', role: 'next', p: 0.5, reduced: true, expected: row(0, 1, 1, 0.5, 1, 0, 3) },
  ])('$case', ({ role, p, reduced, expected }) => {
    expect(round(deckCardStyle(role, p, reduced))).toEqual(expected);
  });
});

describe('SPEC.md section 9, wallet page deck: dragProgress', () => {
  it.each<{ case: string; translationY: number; expected: number }>([
    { case: 'no drag', translationY: 0, expected: 0 },
    { case: 'half the threshold down', translationY: 30, expected: 0.5 },
    { case: 'at the threshold up', translationY: -60, expected: -1 },
    { case: 'past the threshold clamps', translationY: 200, expected: 1 },
  ])('$case', ({ translationY, expected }) => {
    expect(dragProgress(translationY)).toBe(expected);
  });
});
