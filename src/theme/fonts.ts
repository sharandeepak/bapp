import { useFonts } from 'expo-font';

import { fontFiles } from './typography';

/**
 * Loads Poppins. Returns `true` once the fonts are ready or failed to load; on failure
 * text falls back to the system font rather than blocking start-up.
 */
export function useThemeFonts(): boolean {
  const [loaded, error] = useFonts(fontFiles);
  return loaded || error !== null;
}
