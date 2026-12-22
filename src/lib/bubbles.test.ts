import { bubbleSizes } from './bubbles';

// SPEC.md section 7, F1 "Where it goes": area is money, with a floor so the text fits.
describe('bubbleSizes', () => {
  it.each<{ case: string; amounts: number[]; width: number; expected: number[] }>([
    { case: 'no bubbles', amounts: [], width: 350, expected: [] },
    { case: 'one bubble gets the biggest size', amounts: [500], width: 350, expected: [175] },
    { case: 'a quarter of the money is half as wide', amounts: [400, 100], width: 400, expected: [200, 100] },
    { case: 'a tiny amount stops at the floor', amounts: [10000, 1], width: 350, expected: [175, 100] },
    { case: 'more than three are smaller, three to a row', amounts: [400, 400, 400, 1], width: 350, expected: [119, 119, 119, 100] },
    { case: 'a wide window stops at the biggest size', amounts: [100], width: 640, expected: [200] },
    { case: 'nothing spent', amounts: [0, 0], width: 350, expected: [100, 100] },
    { case: 'a very narrow row never goes under the floor', amounts: [100], width: 100, expected: [100] },
  ])('$case', ({ amounts, width, expected }) => {
    expect(bubbleSizes(amounts, width)).toEqual(expected);
  });
});
