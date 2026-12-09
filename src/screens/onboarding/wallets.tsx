// Onboarding step 2, design `onb-2`: wallet tiles to edit, the locked "Other" tile, and the
// dashed "Add wallet" tile (SPEC.md F1 step 2).
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { LockIcon, PencilIcon, PlusIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { Notch } from '@/components/shapes';
import { useHaptics } from '@/hooks/use-haptics';
import { OTHER_WALLET_NAME, useOnboardingWallets, type WalletDraft, type WalletDraftTile } from '@/hooks/use-onboarding';
import { useTheme } from '@/theme';

import { OnboardingFrame } from './frame';
import { WalletSheet } from './wallet-sheet';

export function OnboardingWallets() {
  const { colors, type } = useTheme();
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

  // Tiles flow in two columns; the Other tile and Add tile follow the wallets.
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
          <Text style={[type.label, styles.note, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
            {wallets.problem}
          </Text>
        ) : null
      }
      overlay={<WalletSheet editing={editing} onSave={wallets.save} onRemove={wallets.remove} canRemove={wallets.canRemove} onClose={() => setEditing(null)} />}
      testID="onboarding-wallets-screen"
    >
      <View style={styles.grid}>
        {pairs([
          ...wallets.tiles.map((tile, index) => <DraftTile key={`w-${index}`} tile={tile} notch={index >= 2} onPress={() => open(index, tile)} />),
          <OtherTile key="other" notch={count >= 2} />,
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
            <Text style={[type.label, { color: colors.textMuted, fontFamily: type.micro.fontFamily }]}>Add wallet</Text>
          </PressScale>,
        ]).map(([left, right], row) => (
          <View key={row} style={styles.gridRow}>
            {left}
            {right ?? <View style={styles.cell} />}
          </View>
        ))}
      </View>
    </OnboardingFrame>
  );
}

/** Two tiles per row; an odd last tile keeps half the width. */
function pairs<T>(items: T[]): [T, T | undefined][] {
  const rows: [T, T | undefined][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push([items[i], items[i + 1]]);
  return rows;
}

function DraftTile({ tile, notch, onPress }: { tile: WalletDraftTile; notch: boolean; onPress: () => void }) {
  const { colors, type } = useTheme();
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
          <Text style={styles.emoji}>{tile.icon}</Text>
        </View>
        <View style={[styles.pencil, { backgroundColor: colors.cardAlt }]}>
          <PencilIcon color={colors.textMuted} size={16} />
        </View>
      </View>
      <Text style={[type.label, styles.name, { color: colors.textMuted }]} numberOfLines={1}>
        {tile.name}
      </Text>
      <Text style={[type.amount, { color: colors.text }]} numberOfLines={2}>
        {tile.amountLabel}
      </Text>
      <View style={[styles.bar, { backgroundColor: colors.wallet[tile.colorKey] }]} />
    </PressScale>
  );
}

function OtherTile({ notch }: { notch: boolean }) {
  const { colors, type } = useTheme();
  return (
    // The padded tile sits inside the cell, as in DraftTile. Padding on the flex cell itself
    // made this tile 32 wider than the Add tile beside it.
    <View style={styles.cell}>
      <View style={[styles.tile, styles.fill, { backgroundColor: colors.card }]} accessible accessibilityLabel={`${OTHER_WALLET_NAME}, no limit, always on. Catches anything unassigned`} testID="other-tile">
        {notch ? <Notch /> : null}
        <View style={styles.top}>
          <View style={[styles.circle, { backgroundColor: colors.cardAlt }]}>
            <Text style={styles.emoji}>🧾</Text>
          </View>
          <View style={[styles.lock, { backgroundColor: colors.cardAlt }]}>
            <LockIcon color={colors.textMuted} size={12} />
            <Text style={[type.micro, { color: colors.textMuted }]}>Always on</Text>
          </View>
        </View>
        <Text style={[type.label, styles.name, { color: colors.textMuted }]}>{OTHER_WALLET_NAME}</Text>
        <Text style={[type.amount, { color: colors.text }]}>No limit</Text>
        <Text style={[type.micro, styles.otherNote, { color: colors.textMuted }]}>Catches anything unassigned</Text>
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
  emoji: { fontSize: 20, lineHeight: 24 },
  pencil: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  lock: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999 },
  name: { marginTop: 18 },
  bar: { height: 8, borderRadius: 999, marginTop: 12 },
  otherNote: { marginTop: 8 },
  // flex: 1 stretches the tile to its row, so it matches the wallet tile beside it.
  add: { flex: 1, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 148, padding: 16 },
  note: { textAlign: 'center' },
});
