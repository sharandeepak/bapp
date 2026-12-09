// Wallet picker for the assign, move and pay-from sheets (`review-assign`, entry "Move to
// another wallet"): a 2-column grid of cardAlt tiles with a 40 emoji circle, the name, and
// "₹640 left" (danger ink when overspent) or "₹340 spent" for a wallet with no limit. The
// selected tile has a 2 ink outline.
import { StyleSheet, Text, View } from 'react-native';

import { displayINR } from '@/components/format';
import { PressScale } from '@/components/press-scale';
import type { Paise } from '@/types/ledger';
import { fontFamily, useTheme } from '@/theme';

export type PickerWallet = {
  id: string;
  emoji: string;
  name: string;
  /** Amount left, or spent when `noLimit`. */
  amount: Paise;
  noLimit: boolean;
  isOverspent: boolean;
};

type Props = {
  wallets: PickerWallet[];
  selectedId?: string | null;
  onSelect: (id: string) => void;
  /** `radio` picks a wallet; `button` acts at once, like Quick add, where a tap saves. */
  role?: 'radio' | 'button';
};

const CIRCLE = 40;

export function WalletPickerGrid({ wallets, selectedId, onSelect, role = 'radio' }: Props) {
  // Pairs, so an odd last tile keeps the column width instead of stretching across the row.
  const rows = Array.from({ length: Math.ceil(wallets.length / 2) }, (_, i) => wallets.slice(i * 2, i * 2 + 2));
  return (
    <View style={styles.grid} accessibilityRole={role === 'radio' ? 'radiogroup' : undefined}>
      {rows.map((row) => (
        <View key={row[0].id} style={styles.row}>
          {row.map((wallet) => (
            <PickerTile key={wallet.id} wallet={wallet} selected={wallet.id === selectedId} onSelect={onSelect} role={role} />
          ))}
          {row.length === 1 ? <View style={styles.cell} /> : null}
        </View>
      ))}
    </View>
  );
}

function PickerTile({ wallet, selected, onSelect, role }: { wallet: PickerWallet; selected: boolean; onSelect: (id: string) => void; role: 'radio' | 'button' }) {
  const { colors, type, radii } = useTheme();
  const sub = `${displayINR(wallet.amount)} ${wallet.noLimit ? 'spent' : 'left'}`;
  return (
    <PressScale
      accessibilityRole={role}
      accessibilityLabel={`${wallet.name}, ${sub}`}
      aria-checked={role === 'radio' ? selected : undefined}
      onPress={() => onSelect(wallet.id)}
      containerStyle={styles.cell}
      style={[styles.tile, { borderRadius: radii.tile, backgroundColor: colors.cardAlt, borderColor: selected ? colors.ink : 'transparent' }]}
    >
      <View style={[styles.circle, { backgroundColor: colors.sheet }]}>
        <Text style={styles.emoji}>{wallet.emoji}</Text>
      </View>
      <View>
        <Text style={[type.body, { fontFamily: fontFamily.medium, color: colors.text }]} numberOfLines={1}>
          {wallet.name}
        </Text>
        <Text style={[type.label, { color: wallet.isOverspent ? colors.dangerInk : colors.textMuted }]} numberOfLines={1}>
          {sub}
        </Text>
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  grid: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  cell: { flex: 1 },
  tile: { padding: 12, gap: 12, borderWidth: 2 },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 18, lineHeight: 22 },
});
