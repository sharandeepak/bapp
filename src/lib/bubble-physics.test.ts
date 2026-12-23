import { amountSize, type Body, bubbleRadii, coinRadius, dropIn, labelSize, MIN_RADIUS, settle, stepBodies, WALL } from './bubble-physics';

const field = (radii: number[], rolls = false): Body[] => radii.map((r, i) => dropIn(String(i), r, i, 390, rolls));

// SPEC.md section 7, F1: a bubble's area is its money, and every bubble is at least 48 across.
describe('bubbleRadii', () => {
  const W = 390, H = 500;
  it('area follows money', () => {
    const [big, small] = bubbleRadii([4000, 1000], 5000, W, H, 0.42);
    expect(big / small).toBeCloseTo(2);
  });

  it.each([
    { case: 'a tiny one is 48 across', values: [100000, 1], index: 1, expected: MIN_RADIUS },
    { case: 'one alone does not outgrow the field', values: [100], index: 0, expected: 0.42 * 200 },
    { case: 'nothing', values: [0], index: 0, expected: MIN_RADIUS },
  ])('$case', ({ values, index, expected }) => {
    expect(bubbleRadii(values, values.reduce((a, b) => a + b, 0), 200, 300, 0.6)[index]).toBeCloseTo(expected);
  });

  it('shrinks when money is squeezed out and the total stays', () => {
    const before = bubbleRadii([2000, 3000], 5000, W, H, 0.42);
    const after = bubbleRadii([1000, 3000], 5000, W, H, 0.42);
    expect(after[0]).toBeLessThan(before[0]);
    expect(after[1]).toBe(before[1]);
  });
});

describe('coinRadius', () => {
  it.each([
    { case: 'a phone', w: 390, h: 400, expected: 24 },
    { case: 'a short window: 40 still fit', w: 320, h: 120, expected: 12.36 },
  ])('$case', ({ w, h, expected }) => expect(coinRadius(w, h)).toBeCloseTo(expected, 1));
});

describe('amountSize', () => {
  it.each([
    { case: 'big bubble', r: 80, text: '₹3,010', scale: 1, expected: 20 },
    { case: 'medium', r: 50, text: '₹530', scale: 1, expected: 15 },
    { case: 'smallest', r: 24, text: '₹530', scale: 1, expected: 13 },
    { case: 'long amount in the smallest shrinks', r: 24, text: '₹1,20,000', scale: 1, expected: 8 },
    { case: 'larger system text shrinks to fit too', r: 24, text: '₹1,959', scale: 1.2, expected: 10 },
  ])('$case', ({ r, text, scale, expected }) => expect(Math.floor(amountSize(r, text, scale))).toBe(expected));
});

describe('labelSize', () => {
  it.each([
    { case: 'plenty of room', r: 80, label: 'Groceries', scale: 1, expected: 13 },
    { case: 'a long word shrinks', r: 48, label: 'Entertainment', scale: 1, expected: 11 },
    { case: 'only the longest word has to fit', r: 48, label: 'Everything else', scale: 1, expected: 13 },
    { case: 'too small to read: no label', r: 40, label: 'Entertainment', scale: 1, expected: 0 },
    { case: 'no room for two lines', r: 30, label: 'Food', scale: 1, expected: 0 },
  ])('$case', ({ r, label, scale, expected }) => expect(Math.floor(labelSize(r, label, scale))).toBe(expected));
});

describe('settle', () => {
  it.each([
    { case: 'seven bubbles', w: 390, h: 480, radii: [74, 64, 60, 60, 58, 58, 31], rolls: false },
    { case: '40 coins', w: 390, h: 370, radii: Array(40).fill(24), rolls: true },
    { case: 'a narrow window', w: 320, h: 260, radii: bubbleRadii([3010, 2259, 2030, 1970, 1959, 1899, 530], 13657, 320, 260, 0.42), rolls: false },
  ])('$case rest inside the walls and barely touch', ({ w, h, radii, rolls }) => {
    const bodies = field(radii, rolls);
    settle(bodies, w, h);
    for (const b of bodies) {
      expect(b.x).toBeGreaterThanOrEqual(b.r + WALL - 1);
      expect(b.x).toBeLessThanOrEqual(w - b.r - WALL + 1);
      expect(b.y).toBeLessThanOrEqual(h - b.r + 1);
      expect(b.y).toBeGreaterThan(-b.r);
      expect(b.r).toBeCloseTo(b.t, 0);
    }
    for (let i = 0; i < bodies.length; i += 1)
      for (let j = i + 1; j < bodies.length; j += 1) {
        const [a, b] = [bodies[i], bodies[j]];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan((a.r + b.r) * 0.9);
      }
    // At rest: another step moves nothing far.
    expect(stepBodies(bodies, w, h, null)).toBeLessThan(1);
  });

  it('two bubbles in the same spot part, with no NaN', () => {
    const bodies = field([30, 30]);
    bodies[1] = { ...bodies[0], id: 'b' };
    settle(bodies, 390, 400);
    expect(Math.hypot(bodies[0].x - bodies[1].x, bodies[0].y - bodies[1].y)).toBeGreaterThan(50);
  });

  it('a held bubble stays where the finger is', () => {
    const bodies = field([40, 40]);
    settle(bodies, 390, 400);
    const { x, y } = bodies[0];
    for (let i = 0; i < 30; i += 1) stepBodies(bodies, 390, 400, bodies[0].id);
    expect([bodies[0].x, bodies[0].y]).toEqual([x, y]);
  });
});
