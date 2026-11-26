import { createContext, use } from 'react';

import type { ThemePreference } from '@/types/settings';

import type { ThemeColors } from './colors';
import { type Shadows, radii, size, space, spacing } from './layout';
import { type } from './typography';

export type ColorScheme = 'light' | 'dark';

export type Theme = {
  /** The scheme in use after resolving `preference` against the system scheme. */
  scheme: ColorScheme;
  preference: ThemePreference;
  colors: ThemeColors;
  shadows: Shadows;
  type: typeof type;
  space: typeof space;
  spacing: typeof spacing;
  size: typeof size;
  radii: typeof radii;
  /** System Reduce Motion. When on, slides, scales and springs become short crossfades. */
  reduceMotion: boolean;
};

export const ThemeContext = createContext<Theme | null>(null);

export function useTheme(): Theme {
  const theme = use(ThemeContext);
  if (!theme) throw new Error('useTheme must be used inside <ThemeProvider>');
  return theme;
}
