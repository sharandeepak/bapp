// Colour tokens from design/README.md ("Colour tokens") and the CSS variables in
// design/WalletsApp.dc.html. This file is the only place raw colour values live.

export type WalletAccent = 'lavender' | 'apricot' | 'teal' | 'lime' | 'coral' | 'sky' | 'rose' | 'sand';

export type ThemeColors = {
  canvas: string;
  card: string;
  cardAlt: string;
  ink: string;
  onInk: string;
  text: string;
  textMuted: string;
  /** Small details that must read outdoors, such as the UPI ID and wallet lines on Pay. 4.5:1 or more on `card` and `canvas`. */
  textDetail: string;
  hairline: string;
  dash: string;
  success: string;
  warning: string;
  danger: string;
  successInk: string;
  warningInk: string;
  dangerInk: string;
  summary: string;
  summaryText: string;
  summaryMuted: string;
  summaryPill: string;
  summaryPillText: string;
  nav: string;
  navOn: string;
  navOnText: string;
  navIdleIcon: string;
  /** Text on the danger badge in the nav. White in both schemes. */
  onDanger: string;
  /** Icon colour on a solid warning circle (the warning toast). Near black in both schemes. */
  onWarning: string;
  /** Behind a white brand mark (CRED's logo circle), as on its app icon. Black in both schemes. */
  logoDark: string;
  sheet: string;
  scrim: string;
  /** Onboarding's ground while you pick a goal, and once you are done. */
  groundGoal: string;
  groundDone: string;
  /** Onboarding's coins. `onWalletSmall` reads on all three. */
  coins: readonly string[];
  wallet: Record<WalletAccent, string>;
  /** Text and icon colour on a solid wallet accent. */
  onWallet: Record<WalletAccent, string>;
  /** Small text on any solid wallet accent, such as a spending bubble. 5:1 or more on all eight, where white on lavender and teal is under 3.5:1. Near black in both schemes. */
  onWalletSmall: string;
};

const onWallet: Record<WalletAccent, string> = {
  lavender: '#FFFFFF',
  apricot: '#1B1B1D',
  teal: '#FFFFFF',
  lime: '#1B1B1D',
  coral: '#1B1B1D',
  sky: '#1B1B1D',
  rose: '#1B1B1D',
  sand: '#1B1B1D',
};

export const lightColors: ThemeColors = {
  canvas: '#F0F0F0',
  card: '#FFFFFF',
  cardAlt: '#F4F4F5',
  ink: '#1B1B1D',
  onInk: '#FFFFFF',
  text: '#1B1B1D',
  textMuted: '#8C8C92',
  textDetail: '#66666D',
  hairline: '#E6E6E8',
  dash: '#C9C9CE',
  success: '#3BAA8B',
  warning: '#F2A93B',
  danger: '#E5604D',
  successInk: '#23806A',
  warningInk: '#9A5B0C',
  dangerInk: '#C4412D',
  summary: '#1B1B1D',
  summaryText: '#FFFFFF',
  summaryMuted: '#9A9AA2',
  summaryPill: '#FFFFFF',
  summaryPillText: '#1B1B1D',
  nav: '#1B1B1D',
  navOn: '#FFFFFF',
  navOnText: '#1B1B1D',
  navIdleIcon: '#D4D4D8',
  onDanger: '#FFFFFF',
  onWarning: '#1B1B1D',
  logoDark: '#000000',
  sheet: '#FFFFFF',
  scrim: 'rgba(20,20,24,0.28)',
  groundGoal: '#E4DFFD',
  groundDone: '#FFE9C7',
  coins: ['#FFC97A', '#FFD394', '#F6B95A'],
  wallet: {
    lavender: '#8B7CF6',
    apricot: '#FFC97A',
    teal: '#3BAA8B',
    lime: '#D7EE7A',
    coral: '#FF8F7A',
    sky: '#7CC4F6',
    rose: '#F59AC0',
    sand: '#CDBA9A',
  },
  onWallet,
  onWalletSmall: '#1B1B1D',
};

export const darkColors: ThemeColors = {
  canvas: '#0F0F11',
  card: '#1A1A1E',
  cardAlt: '#25252B',
  ink: '#F2F2F3',
  onInk: '#111113',
  text: '#F2F2F3',
  textMuted: '#8A8A92',
  textDetail: '#A2A2AA',
  hairline: '#2C2C33',
  dash: '#3A3A42',
  success: '#4CC29F',
  warning: '#F6B95A',
  danger: '#EE7562',
  successInk: '#4CC29F',
  warningInk: '#F6B95A',
  dangerInk: '#F08070',
  summary: '#1F1F24',
  summaryText: '#F2F2F3',
  summaryMuted: '#8A8A92',
  summaryPill: '#F2F2F3',
  summaryPillText: '#111113',
  nav: '#F2F2F3',
  navOn: '#111113',
  navOnText: '#F2F2F3',
  navIdleIcon: '#2A2A30',
  onDanger: '#FFFFFF',
  onWarning: '#1B1B1D',
  logoDark: '#000000',
  sheet: '#1F1F24',
  scrim: 'rgba(0,0,0,0.55)',
  groundGoal: '#1D1930',
  groundDone: '#2A2013',
  coins: ['#FFC97A', '#FFD394', '#F6B95A'],
  wallet: {
    lavender: '#9D90FF',
    apricot: '#FFD394',
    teal: '#4CC29F',
    lime: '#DDF28E',
    coral: '#FFA08D',
    sky: '#8FCFFA',
    rose: '#F8ACCB',
    sand: '#D6C6AA',
  },
  onWallet,
  onWalletSmall: '#1B1B1D',
};

/**
 * Tint percentages from design/README.md. Apply with `tint(colour, alpha.warningTag)`.
 */
export const tintAlpha = {
  warningTag: 0.22,
  successTag: 0.16,
  dangerTag: 0.16,
  overspentTrack: 0.24,
  heroPeek: 0.45,
  softTile: 0.22,
} as const;

/** Returns a `#RRGGBB` colour at the given opacity, as `rgba()`. */
export function tint(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
