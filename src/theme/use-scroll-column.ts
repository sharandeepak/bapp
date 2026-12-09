// A sub-screen's scrolling content: the screen column (`useContentColumn()`) with the fixed
// screen edge above and below, plus the bottom safe-area inset. Spread it into a ScrollView's
// `contentContainerStyle` under a header.
import type { ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { spacing } from './layout';
import { useContentColumn } from './use-content-column';

export function useScrollColumn(): ViewStyle {
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  return { ...column, paddingTop: spacing.screenEdge, paddingBottom: spacing.screenEdge + insets.bottom };
}
