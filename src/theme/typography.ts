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
};

export const type = {
  display: { fontFamily: fontFamily.medium, fontSize: 40, lineHeight: 44, letterSpacing: -0.8 },
  /** SemiBold is only for the greeting and onboarding headlines. */
  greeting: { fontFamily: fontFamily.semiBold, fontSize: 30, lineHeight: 36, letterSpacing: -0.5 },
  screenTitle: { fontFamily: fontFamily.medium, fontSize: 20, lineHeight: 26, letterSpacing: -0.2 },
  cardTitle: { fontFamily: fontFamily.medium, fontSize: 17, lineHeight: 22, letterSpacing: 0 },
  amount: { fontFamily: fontFamily.medium, fontSize: 17, lineHeight: 22, letterSpacing: 0 },
  body: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 22, letterSpacing: 0 },
  /** Pair with `colors.textMuted`. */
  label: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 18, letterSpacing: 0 },
  micro: { fontFamily: fontFamily.medium, fontSize: 11, lineHeight: 14, letterSpacing: 0.2 },
  /** Floating nav tab label. */
  navLabel: { fontFamily: fontFamily.medium, fontSize: 10, lineHeight: 12, letterSpacing: 0.2 },
  primaryPill: { fontFamily: fontFamily.medium, fontSize: 16, lineHeight: 22, letterSpacing: 0 },
  secondaryPill: { fontFamily: fontFamily.medium, fontSize: 15, lineHeight: 20, letterSpacing: 0 },
} as const satisfies Record<string, TypeStyle>;
