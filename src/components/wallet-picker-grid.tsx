// Wallet picker for the assign, move and pay-from sheets (`review-assign`, entry "Move to
// another wallet"): a grid of cardAlt tiles, `walletColumns` from `useLayout()` across (2 on a
// phone). Each tile has a 40 emoji circle, the name, and "₹640 left" (danger ink when
// overspent) or "₹340 spent" for a wallet with no limit. The selected tile has a 2 ink outline.
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { displayINR } from '@/components/format';
import { PressScale } from '@/components/press-scale';
import type { Paise } from '@/types/ledger';
import { fontFamily, size, useLayout, useTheme } from '@/theme';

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
  const { walletColumns: columns } = useLayout();
  // Fixed-size rows, so a short last row keeps the column width instead of stretching across.
  const rows = Array.from({ length: Math.ceil(wallets.length / columns) }, (_, i) => wallets.slice(i * columns, (i + 1) * columns));
  return (
    <View style={styles.grid} accessibilityRole={role === 'radio' ? 'radiogroup' : undefined}>
      {rows.map((row) => (
        <View key={row[0].id} style={styles.row}>
          {row.map((wallet) => (
            <PickerTile key={wallet.id} wallet={wallet} selected={wallet.id === selectedId} onSelect={onSelect} role={role} />
          ))}
          {Array.from({ length: columns - row.length }, (_, i) => (
            <View key={`blank${i}`} style={styles.cell} />
          ))}
        </View>
      ))}
    </View>
  );
}

function PickerTile({ wallet, selected, onSelect, role }: { wallet: PickerWallet; selected: boolean; onSelect: (id: string) => void; role: 'radio' | 'button' }) {
  const { colors, radii } = useTheme();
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
        {/* The circle keeps its size at any font scale, so the emoji does too. */}
        <AppText variant="body" style={size.emoji.md} maxFontSizeMultiplier={1}>
          {wallet.emoji}
        </AppText>
      </View>
      <View>
        <AppText variant="body" style={{ fontFamily: fontFamily.medium, color: colors.text }} numberOfLines={1}>
          {wallet.name}
        </AppText>
        <AppText variant="label" style={{ color: wallet.isOverspent ? colors.dangerInk : colors.textMuted }} numberOfLines={1}>
          {sub}
        </AppText>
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
});
