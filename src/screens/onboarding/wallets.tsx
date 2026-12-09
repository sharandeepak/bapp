// Onboarding step 2, design `onb-2`: wallet tiles to edit, the locked "Other" tile, and the
// dashed "Add wallet" tile (SPEC.md F1 step 2).
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { LockIcon, PencilIcon, PlusIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { Notch } from '@/components/shapes';
import { useHaptics } from '@/hooks/use-haptics';
import { OTHER_WALLET_NAME, useOnboardingWallets, type WalletDraft, type WalletDraftTile } from '@/hooks/use-onboarding';
import { size, useLayout, useTheme } from '@/theme';

import { OnboardingFrame } from './frame';
import { WalletSheet } from './wallet-sheet';

export function OnboardingWallets() {
  const { colors, type } = useTheme();
  const { walletColumns } = useLayout();
  const haptics = useHaptics();
  const wallets = useOnboardingWallets();
  const [editing, setEditing] = useState<{ index: number | null; draft: WalletDraft } | null>(null);

  const open = (index: number | null, draft: WalletDraft) => {
    void haptics.impact('light');
    setEditing({ index, draft });
  };

  const next = () => {
    void haptics.impact('light');
    router.push('/onboarding/upi-apps');
  };

  // Tiles flow in `walletColumns` columns; the Other tile and Add tile follow the wallets. Tiles
  // after the first row carry the notch.
  const count = wallets.tiles.length;

  return (
    <OnboardingFrame
      step="wallets"
      title="Your wallets"
      subtitle="Tap a wallet to edit it. Each one tops up on the 1st."
      cta="Continue"
      onNext={next}
      ctaDisabled={wallets.problem !== null}
      footerNote={
        wallets.problem ? (
          <AppText variant="label" style={[styles.note, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
            {wallets.problem}
          </AppText>
        ) : null
      }
      overlay={<WalletSheet editing={editing} onSave={wallets.save} onRemove={wallets.remove} canRemove={wallets.canRemove} onClose={() => setEditing(null)} />}
      testID="onboarding-wallets-screen"
    >
      <View style={styles.grid}>
        {rowsOf(walletColumns, [
          ...wallets.tiles.map((tile, index) => <DraftTile key={`w-${index}`} tile={tile} notch={index >= walletColumns} onPress={() => open(index, tile)} />),
          <OtherTile key="other" notch={count >= walletColumns} />,
          <PressScale
            key="add"
            accessibilityRole="button"
            accessibilityLabel="Add wallet"
            onPress={() => open(null, wallets.blank())}
            testID="add-wallet-tile"
            containerStyle={styles.cell}
            style={[styles.add, { borderColor: colors.dash }]}
          >
            <View style={[styles.circle, { backgroundColor: colors.card }]}>
              <PlusIcon color={colors.text} size={22} />
            </View>
            <AppText variant="label" style={{ color: colors.textMuted, fontFamily: type.micro.fontFamily }}>Add wallet</AppText>
          </PressScale>,
        ]).map((tiles, row) => (
          <View key={row} style={styles.gridRow}>
            {tiles}
            {Array.from({ length: walletColumns - tiles.length }, (_, i) => (
              <View key={`gap-${i}`} style={styles.cell} />
            ))}
          </View>
        ))}
      </View>
    </OnboardingFrame>
  );
}

/** `columns` tiles per row; a short last row keeps each tile one column wide. */
function rowsOf<T>(columns: number, items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));
  return rows;
}

function DraftTile({ tile, notch, onPress }: { tile: WalletDraftTile; notch: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${tile.name}, ${tile.amountLabel}. Edit`}
      onPress={onPress}
      testID={`wallet-tile-${tile.name}`}
      containerStyle={styles.cell}
      style={[styles.tile, styles.fill, { backgroundColor: colors.card }]}
    >
      {notch ? <Notch /> : null}
      <View style={styles.top}>
        <View style={[styles.circle, { backgroundColor: colors.cardAlt }]}>
          <AppText variant="body" style={styles.emoji} maxFontSizeMultiplier={1}>{tile.icon}</AppText>
        </View>
        <View style={[styles.pencil, { backgroundColor: colors.cardAlt }]}>
          <PencilIcon color={colors.textMuted} size={16} />
        </View>
      </View>
      <AppText variant="label" style={[styles.name, { color: colors.textMuted }]} numberOfLines={1}>
        {tile.name}
      </AppText>
      <AppText variant="amount" style={{ color: colors.text }} numberOfLines={2}>
        {tile.amountLabel}
      </AppText>
      <View style={[styles.bar, { backgroundColor: colors.wallet[tile.colorKey] }]} />
    </PressScale>
  );
}

function OtherTile({ notch }: { notch: boolean }) {
  const { colors } = useTheme();
  return (
    // The padded tile sits inside the cell, as in DraftTile. Padding on the flex cell itself
    // made this tile 32 wider than the Add tile beside it.
    <View style={styles.cell}>
      <View style={[styles.tile, styles.fill, { backgroundColor: colors.card }]} accessible accessibilityLabel={`${OTHER_WALLET_NAME}, no limit, always on. Catches anything unassigned`} testID="other-tile">
        {notch ? <Notch /> : null}
        <View style={styles.top}>
          <View style={[styles.circle, { backgroundColor: colors.cardAlt }]}>
            <AppText variant="body" style={styles.emoji} maxFontSizeMultiplier={1}>🧾</AppText>
          </View>
          <View style={[styles.lock, { backgroundColor: colors.cardAlt }]}>
            <LockIcon color={colors.textMuted} size={12} />
            <AppText variant="micro" style={{ color: colors.textMuted }}>Always on</AppText>
          </View>
        </View>
        <AppText variant="label" style={[styles.name, { color: colors.textMuted }]}>{OTHER_WALLET_NAME}</AppText>
        <AppText variant="amount" style={{ color: colors.text }}>No limit</AppText>
        <AppText variant="micro" style={[styles.otherNote, { color: colors.textMuted }]}>Catches anything unassigned</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: 12 },
  gridRow: { flexDirection: 'row', gap: 12 },
  cell: { flex: 1, flexBasis: 0, minWidth: 0 },
  tile: { borderRadius: 20, padding: 16, position: 'relative' },
  fill: { flex: 1 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  // The emoji sits in a fixed 44 circle, so it keeps its size: callers pass maxFontSizeMultiplier 1.
  emoji: size.emoji.md,
  pencil: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  lock: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999 },
  name: { marginTop: 18 },
  bar: { height: 8, borderRadius: 999, marginTop: 12 },
  otherNote: { marginTop: 8 },
  // flex: 1 stretches the tile to its row, so it matches the wallet tile beside it.
  add: { flex: 1, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 148, padding: 16 },
  note: { textAlign: 'center' },
});
