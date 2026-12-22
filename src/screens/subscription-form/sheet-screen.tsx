// The frame of the Subscriptions form sheets: a title with Close, over one scrolling column. Pickers
// go in `overlay`, beside the column, so their scrim covers the whole screen.
import { router } from 'expo-router';
import { type ReactNode, useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { IconButton } from '@/components/button';
import { CloseIcon } from '@/components/icons';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { useContentColumn, useTheme } from '@/theme';

export const closeSheet = () => (router.canGoBack() ? router.back() : router.replace('/subscriptions'));

/**
 * Leaves this screen once. A save can end after Close or Back, and a tap can land while the screen
 * is closing: a second step back would close the screen under it.
 */
export function useLeaveOnce(): (go?: () => void) => void {
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  return (go = closeSheet) => {
    if (left.current) return;
    left.current = true;
    go();
  };
}

type Props = {
  title: string;
  testID: string;
  children: ReactNode;
  overlay?: ReactNode;
  /** For a sheet that also closes itself: both must share one `useLeaveOnce`. */
  onClose?: () => void;
};

export function SheetScreen({ title, children, overlay, onClose, testID }: Props) {
  const { colors, spacing } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  const scroll = useScrolled();
  const leave = useLeaveOnce();
  return (
    <View testID={testID} style={[styles.fill, { backgroundColor: colors.sheet }]}>
      <StickyHeader scrolled={scroll.scrolled} surface="sheet" safeTop={false} style={[column, { paddingTop: 20, paddingBottom: spacing.cardGap }]}>
        <View style={styles.titleRow}>
          <AppText variant="sheetTitle" accessibilityRole="header" style={[styles.fill, { color: colors.text }]}>
            {title}
          </AppText>
          <IconButton icon={CloseIcon} accessibilityLabel="Close" surface="card" compact onPress={onClose ?? (() => leave())} testID="sheet-close" />
        </View>
      </StickyHeader>
      <ScrollView {...scroll.scrollProps} keyboardShouldPersistTaps="handled" contentContainerStyle={[column, { paddingTop: 4, paddingBottom: insets.bottom + spacing.sectionGap }]}>
        {children}
      </ScrollView>
      {overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
