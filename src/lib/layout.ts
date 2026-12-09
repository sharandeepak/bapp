// Window width and font scale to layout tokens (SPEC.md section 9, "Screen size and text size").
// Text sizes never appear here: text follows the font scale, layout follows the width.

export type SizeClass = 'narrow' | 'compact' | 'medium' | 'expanded';

export type Layout = {
  sizeClass: SizeClass;
  /** Window width the tokens were computed for. For views sized to the window, such as a native sheet. */
  windowWidth: number;
  /** Side margin of a screen. */
  gutter: number;
  /** Width of the centred content column, or `null` for the full window width. */
  contentMaxWidth: number | null;
  /**
   * Distance from each window edge to the content column: the gutter, or more on a wide window.
   * Overlays pinned with `left` and `right` use it so they line up with the column.
   */
  columnInset: number;
  /** Wallet cards per row on Home, the wallet picker and onboarding. */
  walletColumns: number;
  /** Side of the Scan viewfinder square. */
  viewfinder: number;
  /** Diameter of the Home summary ring. */
  summaryRing: number;
  /** Uniform scale for the Welcome stage drawn at `WELCOME_STAGE_WIDTH`. At most 1. */
  welcomeScale: number;
};

const VIEWFINDER = 270;
const SUMMARY_RING = 104;
/** Design width of the Welcome stage: the 390 design frame minus two 20 gutters. */
export const WELCOME_STAGE_WIDTH = 350;

type ClassTokens = Pick<Layout, 'gutter' | 'contentMaxWidth' | 'walletColumns'>;

const CLASSES: Record<SizeClass, ClassTokens> = {
  narrow: { gutter: 16, contentMaxWidth: null, walletColumns: 2 },
  compact: { gutter: 20, contentMaxWidth: null, walletColumns: 2 },
  medium: { gutter: 24, contentMaxWidth: 640, walletColumns: 3 },
  expanded: { gutter: 32, contentMaxWidth: 640, walletColumns: 4 },
};

/** At this font scale a narrow window drops to one wallet card per row. */
const NARROW_ONE_COLUMN_FONT_SCALE = 1.5;

function sizeClassFor(width: number): SizeClass {
  if (width < 360) return 'narrow';
  if (width < 600) return 'compact';
  if (width < 840) return 'medium';
  return 'expanded';
}

export function layoutFor({ width, fontScale }: { width: number; fontScale: number }): Layout {
  const sizeClass = sizeClassFor(width);
  const tokens = CLASSES[sizeClass];
  const walletColumns = sizeClass === 'narrow' && fontScale >= NARROW_ONE_COLUMN_FONT_SCALE ? 1 : tokens.walletColumns;
  const inner = width - 2 * tokens.gutter;
  const contentWidth = tokens.contentMaxWidth === null ? inner : Math.min(inner, tokens.contentMaxWidth);
  return {
    sizeClass,
    windowWidth: width,
    ...tokens,
    columnInset: (width - contentWidth) / 2,
    walletColumns,
    viewfinder: Math.min(VIEWFINDER, inner),
    summaryRing: Math.min(SUMMARY_RING, Math.floor(contentWidth / 3)),
    welcomeScale: Math.min(1, contentWidth / WELCOME_STAGE_WIDTH),
  };
}
