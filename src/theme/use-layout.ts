import { useWindowDimensions } from 'react-native';

import { type Layout, layoutFor } from '@/lib/layout';

/**
 * Layout tokens for the current window (SPEC.md section 9, "Screen size and text size").
 * Re-renders on fold, unfold, rotation and font-scale changes.
 */
export function useLayout(): Layout {
  const { width, fontScale } = useWindowDimensions();
  return layoutFor({ width, fontScale });
}
