// Pure list helpers for drag to reorder.

/**
 * Moves `item` to `toIndex`, clamped to the list's ends and rounded to a whole place. A missing
 * item or a `toIndex` that is not a number (NaN from a broken drag measure) returns the list unchanged.
 */
export function moveItem<T>(list: readonly T[], item: T, toIndex: number): T[] {
  const from = list.indexOf(item);
  if (from === -1 || Number.isNaN(toIndex)) return [...list];
  // Remove only this copy, so a list with repeated values never loses one.
  const rest = [...list.slice(0, from), ...list.slice(from + 1)];
  const to = Math.max(0, Math.min(rest.length, Math.round(toIndex)));
  rest.splice(to, 0, item);
  return rest;
}
