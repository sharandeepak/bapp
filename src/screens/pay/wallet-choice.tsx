// "Pay from which wallet?" on Pay: up to six wallet tiles in the person's own order, each saying
// what this payment does to it. A tap selects. Past six wallets the last tile opens the full list.
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { CheckIcon, ListIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import type { PayView, PayWalletTile } from '@/hooks/use-pay';
import { fontFamily, size, tint, tintAlpha, useLayout, useTheme } from '@/theme';

type Props = {
  view: PayView;
  onSelect: (id: string) => void;
  onOpenAll: () => void;
};

const CIRCLE = 36;
const BADGE = 18;
const TILE = 60;
/** With no keypad on screen the tiles get the room. */
const TALL_TILE = 84;
const LINE_MIN_SCALE = 0.85;

export function WalletChoice({ view, onSelect, onOpenAll }: Props) {
  const { colors } = useTheme();
  const { walletColumns: columns } = useLayout();
  const { selected, tiles, moreWallets } = view;
  const nudged = view.nudge === 'wallet';
  const minHeight = view.amount.locked ? TALL_TILE : TILE;

  const cells: { key: string; node: ReactNode }[] = tiles.map((w) => ({
    key: w.id,
    node: <ChoiceTile wallet={w} selected={w.id === selected?.id} minHeight={minHeight} onPress={() => onSelect(w.id)} />,
  }));
  if (moreWallets > 0) cells.push({ key: 'all', node: <AllTile more={moreWallets} minHeight={minHeight} onPress={onOpenAll} /> });
  const rows = Array.from({ length: Math.ceil(cells.length / columns) }, (_, i) => cells.slice(i * columns, (i + 1) * columns));

  return (
    <View style={styles.wrap}>
      <View style={styles.ask}>
        <AppText
          variant="secondaryPill"
          accessibilityRole={nudged ? 'alert' : 'header'}
          accessibilityLiveRegion="polite"
          style={[styles.shrink, { color: nudged ? colors.dangerInk : colors.text }]}
          numberOfLines={1}
          testID="pay-from"
        >
          {selected ? `Pay from ${selected.name}` : nudged ? 'Pick a wallet first' : 'Pay from which wallet?'}
        </AppText>
        {view.isSuggested ? (
          <AppText variant="label" style={{ color: colors.textDetail }} numberOfLines={1} testID="pay-suggested">
            Suggested for this shop
          </AppText>
        ) : null}
      </View>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Pay from">
        {rows.map((row) => (
          <View key={row[0].key} style={styles.row}>
            {row.map((cell) => (
              <View key={cell.key} style={styles.cell}>
                {cell.node}
              </View>
            ))}
            {Array.from({ length: columns - row.length }, (_, i) => (
              <View key={`blank${i}`} style={styles.cell} />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

type TileProps = { minHeight: number; onPress: () => void };

function ChoiceTile({ wallet, selected, minHeight, onPress }: TileProps & { wallet: PayWalletTile; selected: boolean }) {
  const { colors, radii } = useTheme();
  const { sizeClass } = useLayout();
  const { fontScale } = useWindowDimensions();
  // "₹12,800 left after" is wider than a tile on a 360 phone, so it shrinks a little. A narrower
  // tile or larger text would shrink it too far, so there it takes a second line.
  const lines = fontScale > 1 || sizeClass === 'narrow' ? 2 : 1;
  return (
    <PressScale
      accessibilityRole="radio"
      accessibilityLabel={`${wallet.name}, ${wallet.line.text}`}
      aria-checked={selected}
      onPress={onPress}
      testID={`pay-wallet-${wallet.name}`}
      style={[styles.tile, { minHeight, borderRadius: radii.tile, backgroundColor: colors.card, borderColor: selected ? colors.ink : 'transparent' }]}
    >
      <WalletEmoji wallet={wallet} selected={selected} />
      <View style={styles.text}>
        <AppText variant="body" style={{ fontFamily: fontFamily.medium, color: colors.text }} numberOfLines={1}>
          {wallet.name}
        </AppText>
        <AppText
          variant="label"
          style={{ color: wallet.line.isShort ? colors.dangerInk : colors.textDetail }}
          numberOfLines={lines}
          adjustsFontSizeToFit
          minimumFontScale={LINE_MIN_SCALE}
        >
          {wallet.line.text}
        </AppText>
      </View>
    </PressScale>
  );
}

function AllTile({ more, minHeight, onPress }: TileProps & { more: number }) {
  const { colors, radii } = useTheme();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`All wallets, ${more} more`}
      onPress={onPress}
      testID="pay-all-wallets"
      style={[styles.tile, { minHeight, borderRadius: radii.tile, backgroundColor: colors.card, borderColor: 'transparent' }]}
    >
      <View style={[styles.circle, { backgroundColor: colors.cardAlt }]}>
        <ListIcon color={colors.text} size={20} />
      </View>
      <View style={styles.text}>
        <AppText variant="body" style={{ fontFamily: fontFamily.medium, color: colors.text }} numberOfLines={1}>
          All wallets
        </AppText>
        <AppText variant="label" style={{ color: colors.textDetail }} numberOfLines={1}>
          {more} more
        </AppText>
      </View>
    </PressScale>
  );
}

/** The emoji on a soft tint of the wallet's colour, with an ink check when selected. */
export function WalletEmoji({ wallet, selected, surface }: { wallet: PayWalletTile; selected: boolean; /** What it sits on, for the ring around the check. A card by default. */ surface?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.circle, { backgroundColor: tint(colors.wallet[wallet.colorKey], tintAlpha.softTile) }]}>
      {/* The circle keeps its size at any font scale, so the emoji does too. */}
      <AppText variant="body" style={size.emoji.md} maxFontSizeMultiplier={1}>
        {wallet.icon}
      </AppText>
      {selected ? (
        <View style={[styles.badge, { backgroundColor: colors.ink, borderColor: surface ?? colors.card }]}>
          <CheckIcon color={colors.onInk} size={12} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  // "Suggested for this shop" drops to its own line when both do not fit.
  ask: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  shrink: { flexShrink: 1 },
  grid: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  cell: { flex: 1 },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 6, borderWidth: 2 },
  text: { flex: 1, minWidth: 0 },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    right: -5,
    bottom: -5,
    width: BADGE + 4,
    height: BADGE + 4,
    borderRadius: BADGE / 2 + 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
