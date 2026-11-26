import { moveItem } from './list';

const L = ['a', 'b', 'c', 'd'];

// Drag to reorder (SPEC.md section 9: "reorder step"; section 8: Manage wallets and UPI apps).
describe('moveItem', () => {
  it.each<{ case: string; list: string[]; item: string; to: number; expected: string[] }>([
    { case: 'down one place', list: L, item: 'a', to: 1, expected: ['b', 'a', 'c', 'd'] },
    { case: 'up one place', list: L, item: 'c', to: 1, expected: ['a', 'c', 'b', 'd'] },
    { case: 'to the top', list: L, item: 'd', to: 0, expected: ['d', 'a', 'b', 'c'] },
    { case: 'to the bottom', list: L, item: 'a', to: 3, expected: ['b', 'c', 'd', 'a'] },
    { case: 'same place', list: L, item: 'b', to: 1, expected: L },
    { case: 'past the bottom clamps', list: L, item: 'a', to: 10, expected: ['b', 'c', 'd', 'a'] },
    { case: 'above the top clamps', list: L, item: 'c', to: -2, expected: ['c', 'a', 'b', 'd'] },
    { case: 'half a place rounds up', list: L, item: 'a', to: 0.5, expected: ['b', 'a', 'c', 'd'] },
    { case: 'under half a place stays', list: L, item: 'a', to: 0.4, expected: L },
    { case: 'missing item leaves the list', list: L, item: 'z', to: 0, expected: L },
    { case: 'NaN drop index leaves the list', list: L, item: 'c', to: Number.NaN, expected: L },
    { case: 'infinite drop index clamps to the bottom', list: L, item: 'a', to: Number.POSITIVE_INFINITY, expected: ['b', 'c', 'd', 'a'] },
    { case: 'a repeated value moves one copy and keeps the other', list: ['a', 'b', 'a'], item: 'a', to: 2, expected: ['b', 'a', 'a'] },
    { case: 'empty list', list: [], item: 'a', to: 0, expected: [] },
    { case: 'one item', list: ['a'], item: 'a', to: 5, expected: ['a'] },
  ])('$case', ({ list, item, to, expected }) => {
    expect(moveItem(list, item, to)).toEqual(expected);
  });

  it('does not change the list it was given', () => {
    const list = ['a', 'b'];
    moveItem(list, 'a', 1);
    expect(list).toEqual(['a', 'b']);
  });
});
