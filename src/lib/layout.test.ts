import { keypadLayoutFor, layoutFor, type SizeClass } from './layout';

// SPEC.md section 9, "Screen size and text size": size classes, gutters and content max width.
describe('SPEC.md section 9, Screen size and text size: size class', () => {
  it.each<{ case: string; width: number; sizeClass: SizeClass; gutter: number; contentMaxWidth: number | null }>([
    { case: 'cover screen is narrow', width: 280, sizeClass: 'narrow', gutter: 16, contentMaxWidth: null },
    { case: 'small phone is narrow', width: 320, sizeClass: 'narrow', gutter: 16, contentMaxWidth: null },
    { case: 'one below 360 is narrow', width: 359, sizeClass: 'narrow', gutter: 16, contentMaxWidth: null },
    { case: 'exactly 360 is compact', width: 360, sizeClass: 'compact', gutter: 20, contentMaxWidth: null },
    { case: 'Galaxy S23 width is compact', width: 384, sizeClass: 'compact', gutter: 20, contentMaxWidth: null },
    { case: 'Galaxy S25 Ultra width is compact', width: 412, sizeClass: 'compact', gutter: 20, contentMaxWidth: null },
    { case: 'one below 600 is compact', width: 599, sizeClass: 'compact', gutter: 20, contentMaxWidth: null },
    { case: 'exactly 600 is medium', width: 600, sizeClass: 'medium', gutter: 24, contentMaxWidth: 640 },
    { case: 'one below 840 is medium', width: 839, sizeClass: 'medium', gutter: 24, contentMaxWidth: 640 },
    { case: 'exactly 840 is expanded', width: 840, sizeClass: 'expanded', gutter: 32, contentMaxWidth: 640 },
    { case: 'tablet is expanded', width: 1200, sizeClass: 'expanded', gutter: 32, contentMaxWidth: 640 },
  ])('$case', ({ width, sizeClass, gutter, contentMaxWidth }) => {
    const layout = layoutFor({ width, fontScale: 1 });
    expect({ sizeClass: layout.sizeClass, gutter: layout.gutter, contentMaxWidth: layout.contentMaxWidth }).toEqual({ sizeClass, gutter, contentMaxWidth });
  });
});

// SPEC.md section 9, "Screen size and text size": wallet grid columns by size class and font scale.
describe('SPEC.md section 9, Screen size and text size: wallet grid columns', () => {
  it.each<{ case: string; width: number; fontScale: number; expected: number }>([
    { case: 'narrow, small font passes through', width: 320, fontScale: 0.85, expected: 2 },
    { case: 'narrow, default font', width: 320, fontScale: 1, expected: 2 },
    { case: 'narrow, font 1.3', width: 320, fontScale: 1.3, expected: 2 },
    { case: 'narrow, font just under 1.5', width: 320, fontScale: 1.49, expected: 2 },
    { case: 'narrow, font exactly 1.5', width: 320, fontScale: 1.5, expected: 1 },
    { case: 'narrow, font 2.0', width: 320, fontScale: 2, expected: 1 },
    { case: 'narrow edge 359, font 1.5', width: 359, fontScale: 1.5, expected: 1 },
    { case: 'compact, small font passes through', width: 384, fontScale: 0.85, expected: 2 },
    { case: 'compact, default font', width: 384, fontScale: 1, expected: 2 },
    { case: 'compact, font 1.3', width: 384, fontScale: 1.3, expected: 2 },
    { case: 'compact, font just under 1.5', width: 384, fontScale: 1.49, expected: 2 },
    { case: 'compact, font exactly 1.5 stays two', width: 384, fontScale: 1.5, expected: 2 },
    { case: 'compact edge 360, font 2.0 stays two', width: 360, fontScale: 2, expected: 2 },
    { case: 'medium', width: 600, fontScale: 1, expected: 3 },
    { case: 'medium, font 2.0', width: 839, fontScale: 2, expected: 3 },
    { case: 'expanded', width: 840, fontScale: 1, expected: 4 },
    { case: 'expanded, font 2.0', width: 1200, fontScale: 2, expected: 4 },
  ])('$case', ({ width, fontScale, expected }) => {
    expect(layoutFor({ width, fontScale }).walletColumns).toBe(expected);
  });
});

// SPEC.md section 9, "Screen size and text size": the Scan viewfinder is the smaller of 270 and the width minus two gutters.
describe('SPEC.md section 9, Screen size and text size: Scan viewfinder', () => {
  it.each<{ case: string; width: number; expected: number }>([
    { case: 'cover screen caps it at the screen', width: 280, expected: 248 },
    { case: 'one below the full size', width: 301, expected: 269 },
    { case: 'exact width where it reaches 270', width: 302, expected: 270 },
    { case: 'small phone keeps 270', width: 320, expected: 270 },
    { case: 'normal phone keeps 270', width: 412, expected: 270 },
    { case: 'tablet stays 270', width: 1200, expected: 270 },
  ])('$case', ({ width, expected }) => {
    expect(layoutFor({ width, fontScale: 1 }).viewfinder).toBe(expected);
  });
});

// SPEC.md section 9, "Screen size and text size": the summary ring is the smaller of 104 and a third of the content width.
describe('SPEC.md section 9, Screen size and text size: Home summary ring', () => {
  it.each<{ case: string; width: number; expected: number }>([
    { case: 'cover screen rounds down', width: 280, expected: 82 },
    { case: 'small phone', width: 320, expected: 96 },
    { case: 'one below the full size', width: 343, expected: 103 },
    { case: 'exact width where it reaches 104', width: 344, expected: 104 },
    { case: 'normal phone keeps 104', width: 412, expected: 104 },
    { case: 'tablet stays 104', width: 1200, expected: 104 },
  ])('$case', ({ width, expected }) => {
    expect(layoutFor({ width, fontScale: 1 }).summaryRing).toBe(expected);
  });
});

// SPEC.md section 9, "Screen size and text size": the Welcome stage (350 wide) scales down to the content width, never up.
describe('SPEC.md section 9, Screen size and text size: Welcome picture scale', () => {
  it.each<{ case: string; width: number; expected: number }>([
    { case: 'cover screen', width: 280, expected: 0.708571 },
    { case: 'small phone', width: 320, expected: 0.822857 },
    { case: 'one below the full size', width: 389, expected: 0.997143 },
    { case: 'exact width where it reaches 1', width: 390, expected: 1 },
    { case: 'normal phone never scales up', width: 412, expected: 1 },
    { case: 'tablet never scales up', width: 1200, expected: 1 },
  ])('$case', ({ width, expected }) => {
    expect(layoutFor({ width, fontScale: 1 }).welcomeScale).toBeCloseTo(expected, 5);
  });
});

// SPEC.md section 9, "Screen size and text size": layout follows the window width, so the width itself passes through.
describe('SPEC.md section 9, Screen size and text size: window width', () => {
  it.each<{ case: string; width: number; fontScale: number; expected: number }>([
    { case: 'cover screen', width: 280, fontScale: 1, expected: 280 },
    { case: 'one below compact', width: 359, fontScale: 1, expected: 359 },
    { case: 'normal phone', width: 412, fontScale: 1, expected: 412 },
    { case: 'large font does not change it', width: 412, fontScale: 2, expected: 412 },
    { case: 'exactly medium', width: 600, fontScale: 1, expected: 600 },
    { case: 'tablet, wider than the content column', width: 1200, fontScale: 1, expected: 1200 },
  ])('$case', ({ width, fontScale, expected }) => {
    expect(layoutFor({ width, fontScale }).windowWidth).toBe(expected);
  });
});

// SPEC.md section 9, "Screen size and text size": overlays pinned to the window edges line up with the
// content column: one gutter in, or centred at the content max width on a wide window.
describe('SPEC.md section 9, Screen size and text size: content column inset', () => {
  it.each<{ case: string; width: number; expected: number }>([
    { case: 'cover screen uses the narrow gutter', width: 280, expected: 16 },
    { case: 'normal phone uses the gutter', width: 412, expected: 20 },
    { case: 'exactly medium, column narrower than 640', width: 600, expected: 24 },
    { case: 'column exactly 640', width: 688, expected: 24 },
    { case: 'one step past 640, centred', width: 690, expected: 25 },
    { case: 'exactly expanded, centred', width: 840, expected: 100 },
    { case: 'tablet, centred', width: 1200, expected: 280 },
  ])('$case', ({ width, expected }) => {
    expect(layoutFor({ width, fontScale: 1 }).columnInset).toBe(expected);
  });
});

// SPEC.md section 9, "Screen size and text size": the Pay keypad gives way to the wallets on a short window.
describe('SPEC.md section 9, Screen size and text size: keypad', () => {
  it.each<{ case: string; height: number; keyHeight: number; shortWindow: boolean }>([
    { case: 'design frame', height: 844, keyHeight: 56, shortWindow: false },
    { case: 'exactly 760', height: 760, keyHeight: 56, shortWindow: false },
    { case: 'one below 760', height: 759, keyHeight: 48, shortWindow: false },
    { case: 'exactly 700', height: 700, keyHeight: 48, shortWindow: false },
    { case: 'one below 700', height: 699, keyHeight: 44, shortWindow: true },
    { case: 'small phone keeps a 44 touch target', height: 640, keyHeight: 44, shortWindow: true },
  ])('$case', ({ height, keyHeight, shortWindow }) => {
    expect(keypadLayoutFor(height)).toEqual({ keyHeight, shortWindow });
  });
});
