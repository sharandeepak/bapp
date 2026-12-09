// The screen column for onboarding and Settings screens (SPEC.md section 9, "Screen size and
// text size"): side padding of one gutter, and on a wide window a column `contentMaxWidth` wide,
// centred. Spread it into a ScrollView's `contentContainerStyle` or a header row.
import type { ViewStyle } from 'react-native';

import { useLayout } from '@/theme';

export function useContentColumn(): ViewStyle {
  const { gutter, contentMaxWidth } = useLayout();
  return {
    paddingHorizontal: gutter,
    width: '100%',
    maxWidth: contentMaxWidth === null ? undefined : contentMaxWidth + 2 * gutter,
    alignSelf: 'center',
  };
}
