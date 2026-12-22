// Spacing, sizes, radii and depth from design/README.md ("Spacing, radii, depth").
import type { ViewStyle } from 'react-native';

/** 4 pt grid. `space(5)` is 20. */
export const space = (steps: number) => steps * 4;

export const spacing = {
  /** Fixed vertical space at a screen's top and bottom edge. Side margins come from `useLayout().gutter`. */
  screenEdge: 20,
  cardPadding: 20,
  cardGap: 12,
  sectionGap: 24,
} as const;

export const size = {
  iconButton: 48,
  iconButtonInRow: 40,
  icon: 22,
  lineIconStroke: 1.5,
  primaryPill: 56,
  secondaryPill: 44,
  segmented: 52,
  segmentedPadding: 4,
  progressBar: 8,
  minTouch: 44,
  /** Emoji text sizes, each with its line height. Use these instead of a local `fontSize`. */
  emoji: {
    sm: { fontSize: 16, lineHeight: 20 },
    md: { fontSize: 20, lineHeight: 24 },
    lg: { fontSize: 24, lineHeight: 30 },
    /** The 80 emoji circle on the wallet form. */
    xl: { fontSize: 36, lineHeight: 42 },
  },
  nav: {
    height: 64,
    bottom: 16,
    padding: 8,
    tabWidth: 56,
    tabHeight: 48,
    centreGap: 100,
    scan: 76,
    scanIcon: 32,
    scanRing: 6,
    /** Scan button bottom edge above the screen bottom (nav bottom plus 12). */
    scanBottom: 28,
    badge: 18,
    badgeRing: 2,
  },
} as const;

/** Space a tab screen leaves at the bottom so content clears the floating nav. */
export const navClearance = size.nav.bottom + size.nav.height + spacing.sectionGap;

export const radii = {
  hero: 28,
  card: 24,
  tile: 20,
  sheet: 32,
  pill: 999,
  checkbox: 6,
} as const;

/** The tallest a sheet gets: 790 of the 844 drawn, as a share of the window. */
export const SHEET_FULL = 0.94;

export type Shadows = {
  /** Nav, sheets, toasts. */
  floating: ViewStyle;
  /** Scan button. Its 6 px canvas ring is a border, not a shadow. */
  scan: ViewStyle;
};

export const lightShadows: Shadows = {
  floating: { boxShadow: '0px 12px 32px rgba(0,0,0,0.12)' },
  scan: { boxShadow: '0px 12px 28px rgba(0,0,0,0.22)' },
};

// Dark mode has no shadows: surfaces step up instead (canvas, card, cardAlt, sheet).
export const darkShadows: Shadows = {
  floating: {},
  scan: { boxShadow: '0px 12px 28px rgba(0,0,0,0.22)' },
};
