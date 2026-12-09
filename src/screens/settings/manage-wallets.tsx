// Settings > Manage wallets (SPEC.md section 8): drag to reorder, add, open Edit wallet, archive.
// "Other" stays last and cannot be archived. Built from the design system's pieces: the design
// has only the Settings row for it.
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { IconButton, PrimaryPill, TextLink } from '@/components/button';
import { displayINR } from '@/components/format';
import { GripIcon, LockIcon, PencilIcon, PlusIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { Sheet } from '@/components/sheet';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Toast, type ToastMessage } from '@/components/toast';
import { useManageWallets } from '@/hooks/use-manage-wallets';
import type { WalletView } from '@/hooks/use-wallets';
import { size, useTheme } from '@/theme';

import { ArchiveIcon } from './icons';
import { ReorderList } from './reorder-list';
import { useContentColumn } from './column';
import { SubScreenHeader } from './rows';

/**
 * Fixed, not `minHeight`: ReorderList places rows at `index * rowHeight` for the drag maths. The
 * name and amount lines are one line each, and at their caps (1.4) they need 56 of the 68.
 */
const ROW_HEIGHT = 68;

export function ManageWallets() {
  const { colors, type, spacing, radii } = useTheme();
  const insets = useSafeAreaInsets();
  const column = useContentColumn();
  const manage = useManageWallets();
  const [archiving, setArchiving] = useState<WalletView | null>(null);
  // The last wallet asked about stays in the sheet while it slides away.
  const [lastArchiving, setLastArchiving] = useState<WalletView | null>(null);
  if (archiving !== null && archiving !== lastArchiving) setLastArchiving(archiving);
  const sheetWallet = archiving ?? lastArchiving;
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastId = useRef(0);
  const { state } = manage;

  const confirmArchive = async () => {
    if (!archiving) return;
    const name = archiving.name;
    if (await manage.archive(archiving.id)) {
      setArchiving(null);
      setToast({ id: ++toastId.current, kind: 'success', text: `${name} archived.` });
    }
  };

  const failure = manage.reorderState.status === 'error' ? manage.reorderState.error.message : null;

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="manage-wallets-screen">
      <SubScreenHeader title="Manage wallets" />
      <ScrollView contentContainerStyle={[column, { paddingTop: spacing.gutter, paddingBottom: spacing.gutter + insets.bottom, gap: spacing.cardGap }]}>
        <AppText variant="body" style={{ color: colors.textMuted }}>Hold a wallet and drag to reorder. Home shows them in this order.</AppText>
        {state.status === 'loading' ? (
          <LoadingState rows={4} />
        ) : state.status === 'error' ? (
          <ErrorState title="Couldn't load wallets" line={state.error.message} onRetry={manage.retry} />
        ) : state.data.length === 0 ? (
          <EmptyState title="No wallets" line="Add a wallet to start budgeting." neutralIcon />
        ) : (
          <View style={[styles.card, { backgroundColor: colors.card, borderRadius: radii.card }]}>
            <ReorderList
              items={state.data}
              keyOf={(w) => w.id}
              rowHeight={ROW_HEIGHT}
              locked={(w) => w.isSystem}
              onDragStart={manage.dragStart}
              onMove={(id, to) => void manage.move(id, to)}
              renderItem={(wallet, index, guard) => (
                <WalletRow
                  wallet={wallet}
                  divider={index < state.data.length - 1}
                  onEdit={guard(() => router.push(`/wallet/${wallet.id}/edit`))}
                  onArchive={guard(() => {
                    manage.clearErrors();
                    setArchiving(wallet);
                  })}
                  onMove={(direction) => void manage.move(wallet.id, index + (direction === 'up' ? -1 : 1))}
                />
              )}
            />
          </View>
        )}
        {failure ? (
          <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite">
            {`Couldn't save the order. ${failure}`}
          </AppText>
        ) : null}
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Add wallet"
          onPress={() => router.push('/wallet/new')}
          testID="add-wallet"
          style={[styles.add, { borderColor: colors.dash, borderRadius: radii.tile, minHeight: size.primaryPill + 8 }]}
        >
          <View style={[styles.addCircle, { backgroundColor: colors.card }]}>
            <PlusIcon color={colors.text} size={22} />
          </View>
          <AppText variant="label" style={{ color: colors.textMuted, fontFamily: type.micro.fontFamily }}>Add wallet</AppText>
        </PressScale>
      </ScrollView>

      <Sheet
        isPresented={archiving !== null}
        onDismiss={() => setArchiving(null)}
        title={sheetWallet ? `Archive ${sheetWallet.name}?` : undefined}
        subtitle="It stops getting money each month and leaves Home. Its history stays, and you can restore it from Archived."
        testID="archive-sheet"
      >
        <View style={styles.sheetActions}>
          {manage.archiveState.status === 'error' ? <AppText variant="label" style={{ color: colors.dangerInk }}>{manage.archiveState.error.message}</AppText> : null}
          <PrimaryPill
            label={manage.archiveState.status === 'running' ? 'Archiving…' : 'Archive wallet'}
            onPress={() => void confirmArchive()}
            disabled={manage.archiveState.status === 'running'}
            testID="archive-confirm"
          />
          <View style={styles.center}>
            <TextLink label="Cancel" onPress={() => setArchiving(null)} />
          </View>
        </View>
      </Sheet>
      <Toast toast={toast} onHide={() => setToast(null)} />
    </View>
  );
}

type RowProps = {
  wallet: WalletView;
  divider: boolean;
  onEdit: () => void;
  onArchive: () => void;
  onMove: (direction: 'up' | 'down') => void;
};

const MOVE_ACTIONS = [
  { name: 'moveUp', label: 'Move up' },
  { name: 'moveDown', label: 'Move down' },
];

function WalletRow({ wallet, divider, onEdit, onArchive, onMove }: RowProps) {
  const { colors } = useTheme();
  const locked = wallet.isSystem;
  return (
    <View style={[styles.row, { borderBottomColor: colors.hairline, borderBottomWidth: divider ? StyleSheet.hairlineWidth * 2 : 0 }]}>
      <View
        style={styles.grip}
        accessible={!locked}
        accessibilityLabel={locked ? undefined : `Reorder ${wallet.name}`}
        accessibilityHint={locked ? undefined : 'Hold and drag, or use the actions, to change the order'}
        accessibilityActions={locked ? undefined : MOVE_ACTIONS}
        onAccessibilityAction={(e) => onMove(e.nativeEvent.actionName === 'moveUp' ? 'up' : 'down')}
      >
        {locked ? <LockIcon color={colors.textMuted} size={16} /> : <GripIcon color={colors.textMuted} size={18} />}
      </View>
      <View style={[styles.emoji, { backgroundColor: colors.cardAlt }]}>
        <AppText variant="body" style={styles.emojiText} maxFontSizeMultiplier={1}>{wallet.icon}</AppText>
      </View>
      <View style={styles.labels}>
        <AppText variant="body" style={{ color: colors.text }} numberOfLines={1}>
          {wallet.name}
        </AppText>
        <AppText variant="label" style={{ color: colors.textMuted }} numberOfLines={1}>
          {wallet.hasLimit ? `${displayINR(wallet.monthlyAmount)} a month` : 'No limit. Always on'}
        </AppText>
      </View>
      <IconButton icon={PencilIcon} accessibilityLabel={`Edit ${wallet.name}`} onPress={onEdit} surface="card" compact testID={`edit-${wallet.name}`} />
      {locked ? null : <IconButton icon={ArchiveIcon} accessibilityLabel={`Archive ${wallet.name}`} onPress={onArchive} surface="card" compact testID={`archive-${wallet.name}`} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  card: { paddingHorizontal: 12, overflow: 'hidden' },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  grip: { width: 24, height: 44, alignItems: 'center', justifyContent: 'center' },
  emoji: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  // The emoji sits in a fixed 44 circle, so it keeps its size: callers pass maxFontSizeMultiplier 1.
  emojiText: size.emoji.md,
  labels: { flex: 1, minWidth: 0 },
  add: { borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 16 },
  addCircle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  sheetActions: { gap: 12 },
  center: { alignItems: 'center' },
});
