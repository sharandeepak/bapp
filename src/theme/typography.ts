// Type scale from design/README.md ("Type"). Poppins 400, 500 and 600 only.
// Each weight is its own font family, so styles set `fontFamily` and never `fontWeight`
// (Android ignores `fontWeight` on a custom family).
import { Poppins_400Regular, Poppins_500Medium, Poppins_600SemiBold } from '@expo-google-fonts/poppins';

/** Font files for `useFonts`. Keys are the family names the styles below use. */
export const fontFiles = {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
};

export const fontFamily = {
  regular: 'Poppins_400Regular',
  medium: 'Poppins_500Medium',
  semiBold: 'Poppins_600SemiBold',
} as const;

export type TypeStyle = {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  /**
   * How far the system font size may grow this style. `AppText` passes it as
   * `maxFontSizeMultiplier` (SPEC.md section 9, "Screen size and text size").
   */
  maxScale: number;
};

export const type = {
  /** The amount on the Pay screen, typed with the in-app keypad. */
  amountEntry: { fontFamily: fontFamily.medium, fontSize: 56, lineHeight: 64, letterSpacing: -1.6, maxScale: 1.2 },
  display: { fontFamily: fontFamily.medium, fontSize: 32, lineHeight: 38, letterSpacing: -0.64, maxScale: 1.2 },
  /** Onboarding: what to do on the squeeze step, and the last screen's title. */
  prompt: { fontFamily: fontFamily.medium, fontSize: 26, lineHeight: 32, letterSpacing: -0.5, maxScale: 1.2 },
  finale: { fontFamily: fontFamily.medium, fontSize: 38, lineHeight: 44, letterSpacing: -0.9, maxScale: 1.2 },
  /** SemiBold is for the greeting, onboarding headlines and the Subscriptions screens. */
  greeting: { fontFamily: fontFamily.semiBold, fontSize: 24, lineHeight: 30, letterSpacing: -0.4, maxScale: 1.2 },
  /** Title of a tab that leads with a number, such as Subscriptions. */
  pageTitle: { fontFamily: fontFamily.semiBold, fontSize: 28, lineHeight: 34, letterSpacing: -0.6, maxScale: 1.2 },
  /** The question or name a sheet leads with. */
  sheetTitle: { fontFamily: fontFamily.semiBold, fontSize: 22, lineHeight: 28, letterSpacing: -0.4, maxScale: 1.2 },
  /** The name on the subscription form. */
  formTitle: { fontFamily: fontFamily.semiBold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3, maxScale: 1.2 },
  /** Days left on a subscription: on its screen, on the Up next card, and in a small card. */
  countdownLarge: { fontFamily: fontFamily.semiBold, fontSize: 96, lineHeight: 88, letterSpacing: -5, maxScale: 1.1 },
  countdown: { fontFamily: fontFamily.semiBold, fontSize: 84, lineHeight: 80, letterSpacing: -4, maxScale: 1.1 },
  countdownSmall: { fontFamily: fontFamily.semiBold, fontSize: 34, lineHeight: 36, letterSpacing: -1.4, maxScale: 1.2 },
  countdownUnitLarge: { fontFamily: fontFamily.medium, fontSize: 26, lineHeight: 30, letterSpacing: -0.4, maxScale: 1.2 },
  countdownUnit: { fontFamily: fontFamily.medium, fontSize: 24, lineHeight: 28, letterSpacing: -0.4, maxScale: 1.2 },
  /** "Stopped" in place of the days left. */
  countdownStopped: { fontFamily: fontFamily.semiBold, fontSize: 48, lineHeight: 52, letterSpacing: -1.6, maxScale: 1.2 },
  /** A price that leads a form. */
  priceEntry: { fontFamily: fontFamily.semiBold, fontSize: 52, lineHeight: 56, letterSpacing: -1.6, maxScale: 1.2 },
  /** The total of a month. */
  figure: { fontFamily: fontFamily.semiBold, fontSize: 44, lineHeight: 50, letterSpacing: -1.4, maxScale: 1.2 },
  figureSmall: { fontFamily: fontFamily.semiBold, fontSize: 34, lineHeight: 40, letterSpacing: -1, maxScale: 1.2 },
  /** The day of the month beside a runway stop. */
  dayNumber: { fontFamily: fontFamily.semiBold, fontSize: 20, lineHeight: 22, letterSpacing: 0, maxScale: 1.2 },
  /**
   * The Subscriptions screens and sheets are drawn one step larger than the rest of the app: 17 for
   * names and amounts, 15 for text, 13 for details and 11 for captions.
   */
  subsName: { fontFamily: fontFamily.medium, fontSize: 17, lineHeight: 22, letterSpacing: 0, maxScale: 1.3 },
  subsHeading: { fontFamily: fontFamily.semiBold, fontSize: 17, lineHeight: 22, letterSpacing: 0, maxScale: 1.3 },
  subsText: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 22, letterSpacing: 0, maxScale: 1.4 },
  subsTextStrong: { fontFamily: fontFamily.medium, fontSize: 15, lineHeight: 22, letterSpacing: 0, maxScale: 1.3 },
  subsDetail: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 18, letterSpacing: 0, maxScale: 1.4 },
  subsDetailStrong: { fontFamily: fontFamily.medium, fontSize: 13, lineHeight: 18, letterSpacing: 0, maxScale: 1.3 },
  subsCaption: { fontFamily: fontFamily.regular, fontSize: 11, lineHeight: 14, letterSpacing: 0, maxScale: 1.2 },
  /** The one main button of a Subscriptions screen or sheet. */
  subsPill: { fontFamily: fontFamily.medium, fontSize: 16, lineHeight: 20, letterSpacing: 0, maxScale: 1.3 },
  /** Small caps over a group. Write the text in capitals. */
  overline: { fontFamily: fontFamily.semiBold, fontSize: 11, lineHeight: 14, letterSpacing: 1.4, maxScale: 1.2 },
  screenTitle: { fontFamily: fontFamily.medium, fontSize: 18, lineHeight: 24, letterSpacing: -0.18, maxScale: 1.3 },
  cardTitle: { fontFamily: fontFamily.medium, fontSize: 15, lineHeight: 20, letterSpacing: 0, maxScale: 1.3 },
  amount: { fontFamily: fontFamily.medium, fontSize: 15, lineHeight: 20, letterSpacing: 0, maxScale: 1.3 },
  body: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 20, letterSpacing: 0, maxScale: 1.4 },
  /** Pair with `colors.textMuted`. */
  label: { fontFamily: fontFamily.regular, fontSize: 12, lineHeight: 16, letterSpacing: 0, maxScale: 1.4 },
  micro: { fontFamily: fontFamily.medium, fontSize: 11, lineHeight: 14, letterSpacing: 0.2, maxScale: 1.2 },
  /** Floating nav tab label. */
  navLabel: { fontFamily: fontFamily.medium, fontSize: 10, lineHeight: 12, letterSpacing: 0.2, maxScale: 1.2 },
  primaryPill: { fontFamily: fontFamily.medium, fontSize: 15, lineHeight: 20, letterSpacing: 0, maxScale: 1.3 },
  secondaryPill: { fontFamily: fontFamily.medium, fontSize: 14, lineHeight: 20, letterSpacing: 0, maxScale: 1.3 },
} as const satisfies Record<string, TypeStyle>;

/** A type-scale key, such as `body` or `display`. */
export type TypeVariant = keyof typeof type;

/**
 * The `maxFontSizeMultiplier` for a style: the smaller of its `maxScale` and the caller's value.
 * A caller may lower the cap, not raise or remove it: missing values, 0 and values under 1 keep `maxScale`.
 */
export function fontScaleCap(maxScale: number, requested?: number | null): number {
  return requested != null && requested >= 1 ? Math.min(maxScale, requested) : maxScale;
}
