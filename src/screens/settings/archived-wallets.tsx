// Settings > Archived (SPEC.md section 8 and F7): archived wallets with Restore. A restored
// wallet returns to Home and gets this month's credit if it missed it.
import { ScrollView, StyleSheet, View } from 'react-native';
import { useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { SecondaryPill } from '@/components/button';
import { displayINR } from '@/components/format';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Toast, type ToastMessage } from '@/components/toast';
import { useArchivedWallets } from '@/hooks/use-manage-wallets';
import { size, useTheme } from '@/theme';

import { ArchiveIcon } from './icons';
import { useContentColumn } from './column';
import { SubScreenHeader } from './rows';

export function ArchivedWallets() {
  const { colors, spacing, radii } = useTheme();
  const insets = useSafeAreaInsets();
  const column = useContentColumn();
  const archived = useArchivedWallets();
  const [restoring, setRestoring] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastId = useRef(0);
  const { state } = archived;

  const restore = async (id: string, name: string) => {
    setRestoring(id);
    const result = await archived.restore(id);
    setRestoring(null);
    setToast(result.ok ? { id: ++toastId.current, kind: 'success', text: `${name} is back on Home.` } : { id: ++toastId.current, kind: 'error', text: result.message });
  };

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="archived-wallets-screen">
      <SubScreenHeader title="Archived" />
      <ScrollView contentContainerStyle={[column, { paddingTop: spacing.gutter, paddingBottom: spacing.gutter + insets.bottom, gap: spacing.cardGap }]}>
        {state.status === 'loading' ? (
          <LoadingState rows={3} />
        ) : state.status === 'error' ? (
          <ErrorState title="Couldn't load wallets" line={state.error.message} onRetry={archived.retry} />
        ) : state.data.length === 0 ? (
          <EmptyState icon={ArchiveIcon} neutralIcon title="No archived wallets" line="Archive a wallet to hide it from Home. Its history stays." testID="archived-empty" />
        ) : (
          <View style={[styles.card, { backgroundColor: colors.card, borderRadius: radii.card }]}>
            {state.data.map((wallet, i) => (
              <View key={wallet.id} style={[styles.row, { borderBottomColor: colors.hairline, borderBottomWidth: i < state.data.length - 1 ? StyleSheet.hairlineWidth * 2 : 0 }]}>
                <View style={[styles.emoji, { backgroundColor: colors.cardAlt }]}>
                  <AppText variant="body" style={styles.emojiText} maxFontSizeMultiplier={1}>{wallet.icon}</AppText>
                </View>
                <View style={styles.labels}>
                  <AppText variant="body" style={{ color: colors.text }} numberOfLines={1}>
                    {wallet.name}
                  </AppText>
                  <AppText variant="label" style={{ color: colors.textMuted }} numberOfLines={1}>
                    {`${displayINR(wallet.available)} left`}
                  </AppText>
                </View>
                <SecondaryPill
                  label={restoring === wallet.id ? 'Restoring…' : 'Restore'}
                  onPress={() => void restore(wallet.id, wallet.name)}
                  disabled={restoring !== null}
                  surface="card"
                  accessibilityLabel={`Restore ${wallet.name}`}
                  testID={`restore-${wallet.name}`}
                />
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      <Toast toast={toast} onHide={() => setToast(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  card: { paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  emoji: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  // The emoji sits in a fixed 44 circle, so it keeps its size: callers pass maxFontSizeMultiplier 1.
  emojiText: size.emoji.md,
  labels: { flex: 1, minWidth: 0 },
});
