// The screen column (SPEC.md section 9, "Screen size and text size"): side padding of one
// gutter, and on a wide window a column `contentMaxWidth` wide, centred. Spread it into a
// ScrollView's `contentContainerStyle`, a header row or a footer.
import type { ViewStyle } from 'react-native';

import { useLayout } from './use-layout';

export function useContentColumn(): ViewStyle {
  const { gutter, contentMaxWidth } = useLayout();
  return {
    paddingHorizontal: gutter,
    width: '100%',
    maxWidth: contentMaxWidth === null ? undefined : contentMaxWidth + 2 * gutter,
    alignSelf: 'center',
  };
}
