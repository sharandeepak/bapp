import { fontScaleCap, type, type TypeVariant } from './typography';

// SPEC.md section 9, "Screen size and text size": text caps per type style.
describe('type scale maxScale', () => {
  it.each<{ case: string; variant: TypeVariant; expected: number }>([
    { case: 'amountEntry', variant: 'amountEntry', expected: 1.2 },
    { case: 'display', variant: 'display', expected: 1.2 },
    { case: 'greeting', variant: 'greeting', expected: 1.2 },
    { case: 'screenTitle', variant: 'screenTitle', expected: 1.3 },
    { case: 'cardTitle', variant: 'cardTitle', expected: 1.3 },
    { case: 'amount', variant: 'amount', expected: 1.3 },
    { case: 'primaryPill', variant: 'primaryPill', expected: 1.3 },
    { case: 'secondaryPill', variant: 'secondaryPill', expected: 1.3 },
    { case: 'body', variant: 'body', expected: 1.4 },
    { case: 'label', variant: 'label', expected: 1.4 },
    { case: 'micro', variant: 'micro', expected: 1.2 },
    { case: 'navLabel', variant: 'navLabel', expected: 1.2 },
    { case: 'subsText', variant: 'subsText', expected: 1.4 },
    { case: 'subsDetail', variant: 'subsDetail', expected: 1.4 },
    { case: 'subsPill', variant: 'subsPill', expected: 1.3 },
    { case: 'countdownLarge', variant: 'countdownLarge', expected: 1.1 },
  ])('$case', ({ variant, expected }) => {
    expect(type[variant].maxScale).toBe(expected);
  });

  it.each(Object.entries(type).map(([variant, style]) => ({ variant, maxScale: style.maxScale })))(
    '$variant declares a cap between 1 and 2',
    ({ maxScale }) => {
      expect(maxScale).toBeGreaterThanOrEqual(1);
      expect(maxScale).toBeLessThanOrEqual(2);
    },
  );
});

// Design pass 1, item 15: the shrunk type scale.
describe('type scale sizes', () => {
  it.each<{ variant: TypeVariant; size: number; lineHeight: number }>([
    { variant: 'amountEntry', size: 56, lineHeight: 64 },
    { variant: 'display', size: 32, lineHeight: 38 },
    { variant: 'greeting', size: 24, lineHeight: 30 },
    { variant: 'screenTitle', size: 18, lineHeight: 24 },
    { variant: 'cardTitle', size: 15, lineHeight: 20 },
    { variant: 'amount', size: 15, lineHeight: 20 },
    { variant: 'body', size: 14, lineHeight: 20 },
    { variant: 'label', size: 12, lineHeight: 16 },
    { variant: 'micro', size: 11, lineHeight: 14 },
    { variant: 'navLabel', size: 10, lineHeight: 12 },
    { variant: 'primaryPill', size: 15, lineHeight: 20 },
    { variant: 'secondaryPill', size: 14, lineHeight: 20 },
    // design/WalletsApp.dc.html, the Subscriptions screens.
    { variant: 'countdownLarge', size: 96, lineHeight: 88 },
    { variant: 'countdown', size: 84, lineHeight: 80 },
    { variant: 'countdownSmall', size: 34, lineHeight: 36 },
    { variant: 'countdownStopped', size: 48, lineHeight: 52 },
    { variant: 'priceEntry', size: 52, lineHeight: 56 },
    { variant: 'subsName', size: 17, lineHeight: 22 },
    { variant: 'subsText', size: 15, lineHeight: 22 },
    { variant: 'subsDetail', size: 13, lineHeight: 18 },
    { variant: 'subsCaption', size: 11, lineHeight: 14 },
    { variant: 'subsPill', size: 16, lineHeight: 20 },
  ])('$variant is $size / $lineHeight', ({ variant, size, lineHeight }) => {
    expect(type[variant].fontSize).toBe(size);
    expect(type[variant].lineHeight).toBe(lineHeight);
  });
});

// SPEC.md section 9, "Screen size and text size": a caller may lower a cap but not raise or remove it.
describe('fontScaleCap', () => {
  it.each<{ case: string; maxScale: number; requested: number | null | undefined; expected: number }>([
    { case: 'no caller value keeps the style cap', maxScale: 1.3, requested: undefined, expected: 1.3 },
    { case: 'null keeps the style cap', maxScale: 1.3, requested: null, expected: 1.3 },
    { case: 'a lower value lowers the cap', maxScale: 1.3, requested: 1.1, expected: 1.1 },
    { case: 'exactly 1 turns growth off', maxScale: 1.3, requested: 1, expected: 1 },
    { case: 'a higher value cannot raise the cap', maxScale: 1.3, requested: 2, expected: 1.3 },
    { case: 'Infinity cannot raise the cap', maxScale: 1.3, requested: Infinity, expected: 1.3 },
    { case: '0 cannot remove the cap', maxScale: 1.3, requested: 0, expected: 1.3 },
    { case: 'a value under 1 keeps the style cap', maxScale: 1.3, requested: 0.5, expected: 1.3 },
    { case: 'a negative value keeps the style cap', maxScale: 1.3, requested: -1, expected: 1.3 },
    { case: 'NaN keeps the style cap', maxScale: 1.3, requested: NaN, expected: 1.3 },
  ])('$case', ({ maxScale, requested, expected }) => {
    expect(fontScaleCap(maxScale, requested)).toBe(expected);
  });
});
